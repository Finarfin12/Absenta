begin;

-- 1. Personal leave requests for MCP callers (strictly scoped to actor)
create or replace function public.fn_mcp_my_leaves(
  p_status text default null,
  p_year integer default null,
  p_limit integer default 20
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('pending','approved','rejected','cancelled','cancel_requested') then
    raise exception 'Status pengajuan tidak valid.' using errcode = '22023';
  end if;
  if p_year is not null and p_year not between 1 and 9999 then
    raise exception 'Tahun tidak valid.' using errcode = '22023';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', r.id,
      'request_code', r.request_code,
      'start_date', r.start_date,
      'end_date', r.end_date,
      'working_days', r.working_days,
      'duration_type', r.duration_type,
      'status', r.status,
      'reason', r.reason,
      'cancel_reason', r.cancel_reason,
      'created_at', r.created_at,
      'approvals', coalesce((
        select jsonb_agg(jsonb_build_object(
          'approval_id', a.id,
          'role', a.approver_role,
          'status', a.status,
          'assigned_name', assigned.full_name,
          'acted_name', actual.full_name,
          'acted_at', a.acted_at,
          'note', a.note
        ) order by a.sequence_order)
        from public.leave_approvals a
        join public.employees assigned on assigned.id = a.assigned_approver_id
        left join public.employees actual on actual.id = a.acted_by_id
        where a.leave_request_id = r.id
      ), '[]'::jsonb)
    ) order by r.created_at desc, r.id desc), '[]'::jsonb)
    from (
      select lr.*
      from public.leave_requests lr
      where lr.employee_id = actor
        and (p_status is null or lr.status = p_status)
        and (p_year is null or extract(year from lr.start_date) = p_year or extract(year from lr.end_date) = p_year)
      order by lr.created_at desc, lr.id desc
      limit v_limit
    ) r
  );
end
$$;

-- 2. Include approval_id and delegated flag on pending approvals queue (keep privacy)
create or replace function public.fn_mcp_pending_approvals(p_role text default null, p_unit text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  role_name text := absenta_private.actor_role();
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if role_name not in ('am','pm','hr','gm') then return '[]'::jsonb; end if;

  return (select coalesce(jsonb_agg(to_jsonb(entry) order by entry.created_at,entry.request_id),'[]'::jsonb)
    from (
      select a.id as approval_id,r.id as request_id,r.request_code,e.full_name,u.name as business_unit,
        r.start_date,r.end_date,r.working_days,r.duration_type,a.approver_role,r.created_at,
        (a.assigned_approver_id <> actor) as delegated,
        (r.approval_mode = 'parallel' or not exists (
          select from public.leave_approvals previous
          where previous.leave_request_id = r.id and previous.sequence_order < a.sequence_order
            and previous.status <> 'approved'
        )) as ready
      from public.leave_requests r
      join public.leave_approvals a on a.leave_request_id = r.id
      join public.employees e on e.id = r.employee_id
      join public.business_units u on u.id = e.business_unit_id
      where r.status = 'pending' and a.status = 'pending'
        and (p_role is null or a.approver_role = p_role)
        and r.employee_id <> actor
        and (a.assigned_approver_id = actor or absenta_private.is_delegate(a.assigned_approver_id,actor))
        and (p_unit is null or lower(u.name) = lower(p_unit))
    ) entry);
end
$$;

revoke execute on function public.fn_mcp_my_leaves(text,integer,integer),
  public.fn_mcp_pending_approvals(text,text) from public,anon;
grant execute on function public.fn_mcp_my_leaves(text,integer,integer),
  public.fn_mcp_pending_approvals(text,text) to authenticated;

commit;
