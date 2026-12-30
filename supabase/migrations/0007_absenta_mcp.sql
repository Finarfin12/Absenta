begin;

-- Calendar visibility is intentional and uses the existing redacted calendar RPC.
create function public.fn_mcp_calendar(p_start date,p_end date,p_unit text default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_set(calendar, '{leaves}', coalesce((
    select jsonb_agg(event order by position)
    from jsonb_array_elements(calendar->'leaves') with ordinality as events(event, position)
    where p_unit is null or lower(event->>'unit') = lower(p_unit)
  ), '[]'::jsonb))
  from public.fn_leave_calendar(p_start,p_end,'all') calendar
$$;

-- Match employee and ledger RLS scope. The report permission also permits
-- counting reservations for Superadmin without returning request details.
create function public.fn_mcp_employee_balance(p_query text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  admin_access boolean := absenta_private.can_manage_admin();
  balance_year integer := extract(year from (now() at time zone 'Asia/Jakarta'));
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.employee_code),'[]'::jsonb)
    from (
      select e.employee_code,e.full_name,balance_year as year,
        l.quota,l.used,l.adjustments,p.pending,l.posted - p.pending as available
      from public.employees e
      cross join lateral (
        select coalesce(sum(delta_days) filter (where entry_type = 'annual_quota'),0) as quota,
          -coalesce(sum(delta_days) filter (where entry_type in ('leave_deduction','cancel_refund')),0) as used,
          coalesce(sum(delta_days) filter (where entry_type = 'hr_adjustment'),0) as adjustments,
          coalesce(sum(delta_days),0) as posted
        from public.leave_balance_ledger where employee_id = e.id and year = balance_year
      ) l
      cross join lateral (
        select coalesce(sum((working_days_by_year->>balance_year::text)::numeric),0) as pending
        from public.leave_requests where employee_id = e.id and status = 'pending'
      ) p
      where e.is_active and (e.id = actor or admin_access) and (p_query is null or strpos(lower(e.employee_code),lower(p_query)) > 0
        or strpos(lower(e.full_name),lower(p_query)) > 0)
      order by e.employee_code limit 100
    ) entry);
end
$$;

-- Reviewer metadata needs employee joins hidden by employee RLS. The definer
-- explicitly narrows the projection and enforces reviewer assignment/delegation.
create function public.fn_mcp_pending_approvals(p_role text default null,p_unit text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  role_name text := absenta_private.actor_role();
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if role_name not in ('am','pm','hr','gm') or (p_role is not null and p_role <> role_name)
    then return '[]'::jsonb; end if;

  return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.created_at,entry.request_id),'[]'::jsonb)
    from (
      select r.id as request_id,r.request_code,e.full_name,u.name as business_unit,
        r.start_date,r.end_date,r.working_days,r.duration_type,a.approver_role,r.created_at,
        (r.approval_mode = 'parallel' or not exists (
          select from public.leave_approvals previous
          where previous.leave_request_id = r.id and previous.sequence_order < a.sequence_order
            and previous.status <> 'approved'
        )) as ready
      from public.leave_requests r
      join public.leave_approvals a on a.leave_request_id = r.id
      join public.employees e on e.id = r.employee_id
      join public.business_units u on u.id = e.business_unit_id
      where r.status = 'pending' and a.status = 'pending' and a.approver_role = role_name
        and r.employee_id <> actor
        and (a.assigned_approver_id = actor or absenta_private.is_delegate(a.assigned_approver_id,actor))
        and (p_unit is null or lower(u.name) = lower(p_unit))
    ) entry);
end
$$;

-- Report access matches administration or the review scope. Count only the
-- working days that belong to the requested calendar month.
create function public.fn_mcp_monthly_summary(p_year integer,p_month integer,p_unit text default null)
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
          and not exists (select from public.holidays h where h.holiday_date = d.day::date)
      ) days
      where r.start_date <= month_end and r.end_date >= month_start
        and (admin_access or absenta_private.can_read_request(r.id))
        and (p_unit is null or lower(u.name) = lower(p_unit))
      group by u.name,r.status
    ) entry);
end
$$;

create function public.fn_mcp_preview_leave(p_start date,p_end date,p_duration text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  preview jsonb := public.fn_preview_leave(p_start,p_end,p_duration);
  approvers jsonb;
  mode_name text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('role',c.approver_role,'name',e.full_name)
    order by c.sequence_order),'[]'::jsonb)
  into approvers
  from public.fn_build_approval_chain() c join public.employees e on e.id = c.assigned_approver_id;
  select approval_mode into strict mode_name from public.app_settings where id = 1;

  return preview || jsonb_build_object(
    'working_days',(select sum((y->>'days')::numeric) from jsonb_array_elements(preview->'years') y),
    'projected_balance',(select jsonb_agg(jsonb_build_object('year',y->'year',
      'available_after', (y->>'available')::numeric - (y->>'days')::numeric) order by y->'year')
      from jsonb_array_elements(preview->'years') y),
    'approval_mode',case when approvers = '[]'::jsonb then 'automatic' else mode_name end,
    'approvers',approvers);
end
$$;

revoke execute on function public.fn_mcp_calendar(date,date,text),public.fn_mcp_employee_balance(text),
  public.fn_mcp_pending_approvals(text,text),public.fn_mcp_monthly_summary(integer,integer,text),
  public.fn_mcp_preview_leave(date,date,text) from public,anon;
grant execute on function public.fn_mcp_calendar(date,date,text),public.fn_mcp_employee_balance(text),
  public.fn_mcp_pending_approvals(text,text),public.fn_mcp_monthly_summary(integer,integer,text),
  public.fn_mcp_preview_leave(date,date,text) to authenticated;

commit;
