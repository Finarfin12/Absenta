begin;

alter table public.holidays
  add column is_observance boolean not null default false,
  add constraint holidays_exclusive_category check (not (is_joint_leave and is_observance));

create or replace function absenta_private.working_days_by_year(p_start date, p_end date, p_duration text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  allocation jsonb;
begin
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_start < date '0001-01-01' or p_end > date '9999-12-31' or p_end < p_start
  then raise exception 'Rentang tanggal tidak valid.' using errcode = '22023'; end if;
  if p_duration is null or p_duration not in ('full_day','half_day_morning','half_day_afternoon')
  then raise exception 'Durasi cuti tidak valid.' using errcode = '22023'; end if;
  if p_duration <> 'full_day' and p_start <> p_end
  then raise exception 'Cuti setengah hari hanya untuk satu tanggal.' using errcode = '22023'; end if;

  select jsonb_object_agg(work_year, days) into allocation from (
    select extract(year from p_start + span.offset_days)::integer as work_year,
      count(*) * case when p_duration = 'full_day' then 1.0 else 0.5 end as days
    from generate_series(0, p_end - p_start) span(offset_days)
    where extract(isodow from p_start + span.offset_days) <= 5
      and not exists (select 1 from public.holidays h where h.holiday_date = p_start + span.offset_days and not h.is_observance)
    group by 1
  ) totals;
  if allocation is null then raise exception 'Pilih rentang dengan minimal satu hari kerja.' using errcode = '22023'; end if;
  return allocation;
end
$$;

create or replace function public.fn_leave_calendar(p_start date,p_end date,p_scope text default 'all')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_unit uuid;
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_end < p_start or p_end - p_start > 42 or p_scope is null or p_scope not in ('all','unit','mine')
  then raise exception 'Rentang kalender tidak valid.' using errcode = '22023'; end if;

  select business_unit_id into actor_unit from public.employees where id = actor;
  return jsonb_build_object(
    'holidays', coalesce((
      select jsonb_agg(jsonb_build_object('date',h.holiday_date,'name',h.name,'joint',h.is_joint_leave,
        'is_observance',h.is_observance) order by h.holiday_date)
      from public.holidays h where h.holiday_date between p_start and p_end
    ),'[]'::jsonb),
    'leaves', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name',e.full_name,'unit',u.name,'mine',e.id = actor,
        'start',r.start_date,'end',r.end_date,'duration',r.duration_type,
        'status',case when r.status = 'pending' then 'pending' else 'approved' end
      ) order by e.full_name,r.id)
      from public.leave_requests r
      join public.employees e on e.id = r.employee_id
      left join public.business_units u on u.id = e.business_unit_id
      where r.start_date <= p_end and r.end_date >= p_start
        and r.status in ('pending','approved','cancel_requested','completed')
        and (p_scope = 'all' or (p_scope = 'unit' and e.business_unit_id = actor_unit)
          or (p_scope = 'mine' and e.id = actor))
    ),'[]'::jsonb));
end
$$;

create or replace function public.fn_preview_leave(p_start date,p_end date,p_duration text,p_request uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  allocations jsonb;
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_start < absenta_private.local_day() then raise exception 'Tanggal mulai sudah lewat.' using errcode = '22023'; end if;
  allocations := absenta_private.working_days_by_year(p_start,p_end,p_duration);

  return jsonb_build_object(
    'years',(select jsonb_agg(to_jsonb(a) order by a.year)
      from absenta_private.leave_availability(actor,p_request,allocations) a),
    'conflicts',coalesce((
      select jsonb_agg(name order by name) from (
        select distinct e.full_name as name
        from public.leave_requests r
        join public.employees e on e.id = r.employee_id
        join public.employees me on me.id = actor and me.business_unit_id = e.business_unit_id
        where e.id <> actor and r.status in ('pending','approved','cancel_requested')
          and r.start_date <= p_end and r.end_date >= p_start
          and r.duration_type <> case p_duration
            when 'half_day_morning' then 'half_day_afternoon'
            when 'half_day_afternoon' then 'half_day_morning' else '' end
          and exists (
            select from generate_series(greatest(r.start_date,p_start)::timestamp,
              least(r.end_date,p_end)::timestamp,interval '1 day') d(day)
            where extract(isodow from d.day) <= 5
              and not exists (select from public.holidays h where h.holiday_date = d.day::date and not h.is_observance)
          )
      ) names
    ),'[]'::jsonb));
end
$$;

create or replace function public.fn_mcp_monthly_summary(p_year integer,p_month integer,p_unit text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  admin_access boolean := absenta_private.can_manage_admin();
  role_name text := absenta_private.actor_role();
  month_start date;
  month_end date;
begin
  if not admin_access and (role_name is null or role_name not in ('am','pm','gm'))
    then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_year is null or p_year not between 1 and 9999 or p_month is null or p_month not between 1 and 12
    then raise exception 'Bulan tidak valid.' using errcode = '22023'; end if;
  month_start := make_date(p_year,p_month,1);
  month_end := (month_start + interval '1 month')::date - 1;

  return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.business_unit,entry.status),'[]'::jsonb)
    from (
      select u.name as business_unit,r.status,count(*) as requests,sum(days.total) as working_days
      from public.leave_requests r
      join public.employees e on e.id = r.employee_id
      join public.business_units u on u.id = e.business_unit_id
      cross join lateral (
        select count(*) * case when r.duration_type = 'full_day' then 1 else 0.5 end as total
        from generate_series(greatest(r.start_date,month_start)::timestamp,
          least(r.end_date,month_end)::timestamp,interval '1 day') d(day)
        where extract(isodow from d.day) <= 5
          and not exists (select from public.holidays h where h.holiday_date = d.day::date and not h.is_observance)
      ) days
      where r.start_date <= month_end and r.end_date >= month_start
        and (admin_access or absenta_private.can_read_request(r.id))
        and (p_unit is null or lower(u.name) = lower(p_unit))
      group by u.name,r.status
    ) entry);
end
$$;

commit;
