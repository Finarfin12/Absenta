begin;

-- Only a revision number is published. Calendar and request details use separate read paths.
create table public.leave_calendar_revision (
  id integer primary key check (id = 1),
  revision bigint not null default 0
);
insert into public.leave_calendar_revision(id) values (1);
alter table public.leave_calendar_revision enable row level security;
revoke all on public.leave_calendar_revision from public,anon,authenticated;
grant select on public.leave_calendar_revision to authenticated;
create policy calendar_revision_active_read on public.leave_calendar_revision
  for select to authenticated using ((select absenta_private.actor_id()) is not null);

create function absenta_private.bump_calendar_revision() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.leave_calendar_revision set revision = revision + 1 where id = 1;
  return null;
end
$$;
revoke execute on function absenta_private.bump_calendar_revision() from public,anon,authenticated;

-- Defer the shared revision lock until leave and balance writes have finished.
create constraint trigger calendar_leave_changed after insert or update or delete on public.leave_requests
  deferrable initially deferred for each row execute function absenta_private.bump_calendar_revision();
create constraint trigger calendar_holiday_changed after insert or update or delete on public.holidays
  deferrable initially deferred for each row execute function absenta_private.bump_calendar_revision();
create constraint trigger calendar_employee_changed after update of full_name,business_unit_id on public.employees
  deferrable initially deferred for each row execute function absenta_private.bump_calendar_revision();
create constraint trigger calendar_unit_changed after update of name on public.business_units
  deferrable initially deferred for each row execute function absenta_private.bump_calendar_revision();

do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.leave_calendar_revision;
    if exists (select from pg_publication_tables where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = 'leave_requests') then
      alter publication supabase_realtime drop table public.leave_requests;
    end if;
  end if;
end
$$;

create function public.fn_leave_calendar(p_start date,p_end date,p_scope text default 'all')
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
      select jsonb_agg(jsonb_build_object('date',h.holiday_date,'name',h.name,'joint',h.is_joint_leave) order by h.holiday_date)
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

create function public.fn_leave_balance(p_year integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_year is null or p_year not between 1 and 9999
  then raise exception 'Tahun tidak valid.' using errcode = '22023'; end if;

  return (
    select jsonb_build_object(
      'quota',coalesce(sum(delta_days) filter (where entry_type = 'annual_quota'),0),
      'used',-coalesce(sum(delta_days) filter (where entry_type in ('leave_deduction','cancel_refund')),0),
      'pending',absenta_private.reserved(actor,p_year),
      'available',absenta_private.balance(actor,p_year) - absenta_private.reserved(actor,p_year))
    from public.leave_balance_ledger where employee_id = actor and year = p_year
  );
end
$$;

create function absenta_private.leave_availability(p_employee uuid,p_request uuid,p_allocations jsonb)
returns table(year integer,days numeric,available numeric)
language sql stable set search_path = ''
as $$
  select allocation.key::integer,allocation.value::numeric,
    absenta_private.balance(p_employee,allocation.key::integer)
      - absenta_private.reserved(p_employee,allocation.key::integer)
      + coalesce((r.working_days_by_year ->> allocation.key)::numeric,0)
  from jsonb_each_text(p_allocations) allocation
  left join public.leave_requests r on r.id = p_request and r.employee_id = p_employee and r.status = 'pending'
  order by 1
$$;
revoke execute on function absenta_private.leave_availability(uuid,uuid,jsonb) from public,anon,authenticated;

create function public.fn_preview_leave(p_start date,p_end date,p_duration text,p_request uuid default null)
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
              and not exists (select from public.holidays h where h.holiday_date = d.day::date)
          )
      ) names
    ),'[]'::jsonb));
end
$$;

create function public.fn_update_leave(
  p_request uuid,p_start date,p_end date,p_duration text,p_reason text,p_attachment_path text,
  p_updated_at timestamptz default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  request public.leave_requests%rowtype;
  allocations jsonb;
  old_approvals jsonb;
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  select * into request from public.leave_requests where id = p_request and employee_id = actor for update;
  if not found then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if request.status <> 'pending' or request.end_date < absenta_private.local_day()
    or (p_updated_at is not null and request.updated_at <> p_updated_at)
  then raise exception 'Pengajuan sudah berubah atau tidak dapat diubah.' using errcode = '22023'; end if;
  if p_start < absenta_private.local_day() then raise exception 'Tanggal mulai sudah lewat.' using errcode = '22023'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'Isi alasan cuti.' using errcode = '22023'; end if;
  perform 1 from public.employees where id = actor and is_active for no key update;
  if not found then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  allocations := absenta_private.working_days_by_year(p_start,p_end,p_duration);
  if exists (select from absenta_private.leave_availability(actor,p_request,allocations) where available < days)
  then raise exception 'Saldo cuti tahunan tidak mencukupi.' using errcode = '23514'; end if;

  if row(request.start_date,request.end_date,request.duration_type,request.reason,request.attachment_path,request.working_days_by_year)
    is not distinct from row(p_start,p_end,p_duration,btrim(p_reason),p_attachment_path,allocations)
  then return p_request; end if;

  update public.leave_requests set start_date = p_start,end_date = p_end,duration_type = p_duration,
    reason = btrim(p_reason),attachment_path = p_attachment_path,working_days_by_year = allocations,
    working_days = (select sum(value::numeric) from jsonb_each_text(allocations))
    where id = p_request;

  select jsonb_agg(to_jsonb(a) order by a.sequence_order) into old_approvals
    from public.leave_approvals a where a.leave_request_id = p_request;
  -- New approval IDs invalidate decisions sent from an older draft.
  update public.leave_approvals set id = gen_random_uuid(),status = 'pending',
    acted_by_id = null,action_type = null,note = null,acted_at = null where leave_request_id = p_request;
  insert into public.audit_logs(actor_id,action,target_id,details)
    values (actor,'leave_updated',p_request,jsonb_build_object('previous_approvals',old_approvals));
  insert into public.notifications(recipient_id,title,body,type,reference_request_id)
    select assigned_approver_id,'Pengajuan cuti diperbarui','Tinjau kembali pengajuan yang telah diubah.',
      'approval_needed',p_request
    from public.leave_approvals a where a.leave_request_id = p_request
      and (request.approval_mode = 'parallel' or a.sequence_order = 1);
  return p_request;
end
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('leave-attachments','leave-attachments',false,5242880,array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = excluded.public,file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create function absenta_private.validate_leave_attachment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.attachment_path is not null and (
    new.attachment_path !~ ('^' || new.employee_id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$')
    or not exists (select from storage.objects where bucket_id = 'leave-attachments' and name = new.attachment_path for key share)
  ) then raise exception 'Lampiran tidak tersedia atau tidak valid.' using errcode = '22023'; end if;
  return new;
end
$$;
revoke execute on function absenta_private.validate_leave_attachment() from public,anon,authenticated;
create trigger validate_leave_attachment before insert or update of attachment_path on public.leave_requests
  for each row execute function absenta_private.validate_leave_attachment();

create function absenta_private.can_read_leave_attachment(p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.leave_requests where attachment_path = p_name
      and absenta_private.can_read_request(id)
  )
$$;
revoke execute on function absenta_private.can_read_leave_attachment(text) from public,anon,authenticated;
grant execute on function absenta_private.can_read_leave_attachment(text) to authenticated;

create policy leave_attachment_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'leave-attachments'
    and name ~ ('^' || (select absenta_private.actor_id())::text || '/[0-9a-f-]{36}\.(pdf|jpg|png)$'));
create policy leave_attachment_select on storage.objects for select to authenticated
  using (bucket_id = 'leave-attachments' and (
    split_part(name,'/',1) = (select absenta_private.actor_id())::text
    or absenta_private.can_read_leave_attachment(name)
  ));

-- Only unattached uploads can be removed through the client.
create policy leave_attachment_delete on storage.objects for delete to authenticated
  using (bucket_id = 'leave-attachments' and split_part(name,'/',1) = (select absenta_private.actor_id())::text
    and not absenta_private.can_read_leave_attachment(name));

revoke execute on function public.fn_leave_calendar(date,date,text),public.fn_leave_balance(integer),
  public.fn_preview_leave(date,date,text,uuid),public.fn_update_leave(uuid,date,date,text,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function public.fn_leave_calendar(date,date,text),public.fn_leave_balance(integer),
  public.fn_preview_leave(date,date,text,uuid),public.fn_update_leave(uuid,date,date,text,text,text,timestamptz)
  to authenticated;

commit;
