begin;

-- 1. Default functional approver on job_titles
alter table public.job_titles
  add column if not exists default_approver_id uuid references public.employees(id);

-- 2. Master validation trigger (business_units, employees, job_titles)
create or replace function absenta_private.validate_hr_master()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
begin
  if tg_table_name = 'business_units' then
    if new.pm_employee_id is not null and (tg_op = 'INSERT' or old.pm_employee_id is distinct from new.pm_employee_id)
      and not exists (
        select 1 from public.employees
        where id = new.pm_employee_id and is_active and role in ('pm','hr','gm')
      )
    then raise exception 'Pilih PM Unit yang aktif.' using errcode = '22023'; end if;
  elsif tg_table_name = 'employees' then
    if (tg_op = 'INSERT' or old.business_unit_id is distinct from new.business_unit_id)
      and not exists (select 1 from public.business_units where id = new.business_unit_id and is_active)
    then raise exception 'Pilih Bisnis Unit yang aktif.' using errcode = '22023'; end if;
    if (tg_op = 'INSERT' or old.job_title_id is distinct from new.job_title_id)
      and not exists (select 1 from public.job_titles where id = new.job_title_id and is_active)
    then raise exception 'Pilih jabatan yang aktif.' using errcode = '22023'; end if;
    if new.assigned_am_id is not null and (tg_op = 'INSERT' or old.assigned_am_id is distinct from new.assigned_am_id)
      and not exists (
        select 1 from public.employees
        where id = new.assigned_am_id and is_active and role in ('am','pm') and id <> new.id
      )
    then raise exception 'Pilih Atasan Fungsional yang aktif.' using errcode = '22023'; end if;
  elsif tg_table_name = 'job_titles' then
    if new.default_approver_id is not null and (tg_op = 'INSERT' or old.default_approver_id is distinct from new.default_approver_id)
      and not exists (
        select 1 from public.employees
        where id = new.default_approver_id and is_active and role in ('am','pm')
      )
    then raise exception 'Pilih Atasan Fungsional Default yang aktif.' using errcode = '22023'; end if;
  end if;
  if tg_op = 'INSERT' and actor is not null then
    insert into public.audit_logs(actor_id,action,target_id,details)
      values (actor,'master_created',new.id,jsonb_build_object('table',tg_table_name));
  end if;
  return new;
end
$$;

drop trigger if exists validate_hr_job on public.job_titles;
create trigger validate_hr_job before insert or update of default_approver_id on public.job_titles
  for each row execute function absenta_private.validate_hr_master();

-- 3. Flexible approver resolution & chain deduplication
create or replace function absenta_private.resolve_approver(
  p_role text,
  p_configured uuid,
  p_requester uuid,
  p_can_infer boolean
)
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare
  candidates uuid[];
begin
  select array_agg(id) into candidates
  from public.employees
  where is_active
    and id <> p_requester
    and (
      (
        p_configured is not null
        and id = p_configured
        and (
          (p_role = 'am' and role in ('am','pm'))
          or (p_role = 'pm' and role in ('pm','hr','gm'))
          or (p_role in ('hr','gm') and role = p_role)
        )
      )
      or (p_configured is null and p_can_infer and role = p_role)
    );
  if coalesce(cardinality(candidates),0) <> 1 then
    raise exception 'Penanggung jawab % belum dikonfigurasi dengan tepat.', upper(p_role) using errcode = '22023';
  end if;
  return candidates[1];
end
$$;

create or replace function absenta_private.approval_chain(p_employee uuid)
returns table(approver_role text, assigned_approver_id uuid, sequence_order integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  requester public.employees%rowtype;
  requester_job public.job_titles%rowtype;
  settings public.app_settings%rowtype;
  v_am uuid;
  v_pm uuid;
  v_hr uuid;
  v_gm uuid;
begin
  select * into requester from public.employees where id = p_employee and is_active;
  if not found or requester.role in ('hr','gm') then return; end if;

  select * into strict settings from public.app_settings where id = 1;
  select * into strict requester_job from public.job_titles where id = requester.job_title_id;

  if requester.role = 'staff' and requester_job.requires_am_approval then
    v_am := absenta_private.resolve_approver(
      'am',
      coalesce(requester.assigned_am_id, requester_job.default_approver_id, settings.default_am_id),
      p_employee,
      false
    );
  end if;

  if requester.role in ('staff','am') then
    v_pm := absenta_private.resolve_approver(
      'pm',
      (select pm_employee_id from public.business_units where id = requester.business_unit_id and is_active),
      p_employee,
      false
    );
  end if;

  v_hr := absenta_private.resolve_approver('hr', settings.approval_hr_id, p_employee, true);
  v_gm := absenta_private.resolve_approver('gm', settings.approval_gm_id, p_employee, true);

  return query
    with raw_chain as (
      select r.approver_role, r.assigned_approver_id, r.sequence_order
      from (values
        ('am'::text, v_am, 1),
        ('pm'::text, v_pm, 2),
        ('hr'::text, v_hr, 3),
        ('gm'::text, v_gm, 4)
      ) as r(approver_role, assigned_approver_id, sequence_order)
      where r.assigned_approver_id is not null
    ),
    deduped as (
      select distinct on (c.assigned_approver_id)
        c.approver_role,
        c.assigned_approver_id,
        c.sequence_order
      from raw_chain c
      order by c.assigned_approver_id, c.sequence_order desc
    )
    select d.approver_role, d.assigned_approver_id, d.sequence_order
    from deduped d
    order by d.sequence_order asc;
end
$$;

-- 4. Decision, RLS read helper, Review Workspace, and MCP Pending Approvals
create or replace function public.fn_decide_leave(
  p_approval uuid,
  p_decision text,
  p_note text default null,
  p_override boolean default false
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text := absenta_private.actor_role();
  approval public.leave_approvals%rowtype;
  request public.leave_requests%rowtype;
  decision_type text;
  final_status text := 'pending';
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Keputusan tidak valid.' using errcode = '22023'; end if;
  if (p_decision = 'rejected' or p_override) and coalesce(p_note,'') !~ '[^[:space:]]'
  then raise exception 'Isi alasan keputusan.' using errcode = '22023'; end if;

  select r.* into strict request from public.leave_requests r
    join public.leave_approvals a on r.id = a.leave_request_id where a.id = p_approval for update of r;
  select * into strict approval from public.leave_approvals where id = p_approval;
  if request.employee_id = actor then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  if not coalesce(p_override,false) and actor_role in ('am','pm','hr','gm') and approval.assigned_approver_id = actor then
    decision_type := 'normal';
  elsif not coalesce(p_override,false) and absenta_private.is_delegate(approval.assigned_approver_id,actor) then
    decision_type := 'delegated';
  elsif p_override and actor_role in ('hr','gm') and approval.approver_role in ('am','pm') then
    if not absenta_private.approver_on_leave(approval.assigned_approver_id) then raise exception 'Syarat ambil alih belum terpenuhi.' using errcode = '42501'; end if;
    decision_type := actor_role || '_override';
  else
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;

  if approval.status = p_decision and approval.acted_by_id = actor then return request.status; end if;
  if request.status <> 'pending' or approval.status <> 'pending' then
    raise exception 'Keputusan sudah tercatat atau pengajuan telah ditutup.' using errcode = '22023';
  end if;
  if request.approval_mode = 'sequential' and exists (
    select 1 from public.leave_approvals where leave_request_id = request.id
      and sequence_order < approval.sequence_order and status <> 'approved'
  ) then raise exception 'Tunggu keputusan pihak sebelumnya.' using errcode = '22023'; end if;

  update public.leave_approvals set status = p_decision, acted_by_id = actor, action_type = decision_type,
    note = nullif(btrim(p_note),''), acted_at = clock_timestamp() where id = p_approval;

  if p_override then
    insert into public.audit_logs(actor_id,action,target_id,details)
    values (actor,decision_type,p_approval,jsonb_build_object('reason',btrim(p_note),'decision',p_decision));
  end if;

  if p_decision = 'rejected' then
    update public.leave_requests set status = 'rejected' where id = request.id;
    final_status := 'rejected';
  elsif not exists (select 1 from public.leave_approvals where leave_request_id = request.id and status <> 'approved') then
    perform absenta_private.finalize_approval(request.id,actor);
    final_status := 'approved';
  elsif request.approval_mode = 'sequential' then
    insert into public.notifications(recipient_id,title,body,type,reference_request_id)
      select assigned_approver_id,'Pengajuan cuti baru','Pengajuan menunggu keputusan Anda.','approval_needed',request.id
      from public.leave_approvals where leave_request_id = request.id and status = 'pending'
      order by sequence_order limit 1;
  end if;
  if final_status <> 'pending' then
    insert into public.notifications(recipient_id,title,body,type,reference_request_id)
      values (request.employee_id,'Keputusan pengajuan cuti',
        case when final_status = 'approved' then 'Cuti tahunan disetujui.' else 'Pengajuan cuti ditolak.' end,
        final_status,request.id);
  end if;
  return final_status;
end
$$;

create or replace function absenta_private.can_read_request(p_request uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leave_requests r where r.id = p_request and (
      r.employee_id = (select absenta_private.actor_id())
      or (select absenta_private.actor_role()) in ('hr','gm')
      or exists (
        select 1 from public.leave_approvals a where a.leave_request_id = r.id
        and (
          a.assigned_approver_id = (select absenta_private.actor_id())
          or (r.status = 'pending' and a.status = 'pending' and absenta_private.is_delegate(a.assigned_approver_id, (select absenta_private.actor_id())))
          or a.acted_by_id = (select absenta_private.actor_id())
        )
      )
    )
  )
$$;

create or replace function public.fn_review_workspace(p_request uuid default null, p_cancellations boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text := absenta_private.actor_role();
  result jsonb;
begin
  if (coalesce(p_cancellations,false) and not absenta_private.can_manage_admin())
    or (not coalesce(p_cancellations,false) and (actor_role is null or actor_role not in ('am','pm','hr','gm')))
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  with requests as (
    select r.*, e.full_name as employee_name, u.name as unit_name
    from public.leave_requests r
    join public.employees e on e.id = r.employee_id
    join public.business_units u on u.id = e.business_unit_id
    where (p_request is null or r.id = p_request)
      and (p_cancellations or actor_role in ('hr','gm') or exists (
        select 1 from public.leave_approvals a where a.leave_request_id = r.id
          and (a.assigned_approver_id = actor or a.acted_by_id = actor
            or (r.status = 'pending' and a.status = 'pending'
              and absenta_private.is_delegate(a.assigned_approver_id,actor)))
      ))
      and (p_request is not null or r.status = case when p_cancellations then 'cancel_requested' else 'pending' end)
      and (not p_cancellations or r.status = 'cancel_requested')
  ), decisions as (
    select a.*, r.employee_id, original.full_name as assigned_name,
      original_job.name as assigned_job_title,
      actual.full_name as acted_name,
      a.status = 'pending' and r.status = 'pending'
        and (r.approval_mode = 'parallel' or not exists (
          select 1 from public.leave_approvals prev where prev.leave_request_id = r.id
            and prev.sequence_order < a.sequence_order and prev.status <> 'approved'
        )) as ready,
      absenta_private.is_delegate(a.assigned_approver_id,actor) as delegated,
      actor_role in ('hr','gm') and a.approver_role in ('am','pm')
        and a.status = 'pending' and r.status = 'pending'
        and absenta_private.approver_on_leave(a.assigned_approver_id) as on_leave
    from requests r join public.leave_approvals a on a.leave_request_id = r.id
    join public.employees original on original.id = a.assigned_approver_id
    left join public.job_titles original_job on original_job.id = original.job_title_id
    left join public.employees actual on actual.id = a.acted_by_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'request_code',r.request_code,'employee_name',r.employee_name,'unit_name',r.unit_name,
    'start_date',r.start_date,'end_date',r.end_date,'working_days',r.working_days,
    'duration_type',r.duration_type,'status',r.status,
    'reason',case when p_request is not null then r.reason end,
    'cancel_reason',case when p_request is not null then r.cancel_reason end,
    'attachment_path',case when p_request is not null then r.attachment_path end,
    'approvals',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.id,'role',a.approver_role,'status',a.status,'assigned_name',a.assigned_name,
      'assigned_job_title',a.assigned_job_title,
      'acted_name',a.acted_name,'acted_at',a.acted_at,'action_type',a.action_type,
      'note',case when p_request is not null then a.note end,
      'delegated',a.delegated and a.status = 'pending','on_leave',a.on_leave,
      'can_decide',a.ready and actor <> a.employee_id
        and (a.delegated or a.assigned_approver_id = actor),
      'can_override',a.ready and a.on_leave and actor <> a.employee_id
    ) order by a.sequence_order) from decisions a where a.leave_request_id = r.id),'[]'::jsonb)
  ) order by r.created_at,r.id),'[]'::jsonb) into result
  from requests r;
  return result;
end
$$;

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
      where r.status = 'pending' and a.status = 'pending'
        and (p_role is null or a.approver_role = p_role)
        and r.employee_id <> actor
        and (a.assigned_approver_id = actor or absenta_private.is_delegate(a.assigned_approver_id,actor))
        and (p_unit is null or lower(u.name) = lower(p_unit))
    ) entry);
end
$$;

revoke execute on function absenta_private.validate_hr_master(),
  absenta_private.resolve_approver(text,uuid,uuid,boolean),
  absenta_private.approval_chain(uuid) from public,anon,authenticated;
revoke execute on function absenta_private.can_read_request(uuid) from public,anon;
grant execute on function absenta_private.can_read_request(uuid) to authenticated;

commit;
