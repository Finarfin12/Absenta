begin;

create function absenta_private.approver_on_leave(p_employee uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.leave_requests r
    where r.employee_id = p_employee and r.status in ('approved','cancel_requested')
      and absenta_private.local_day() between r.start_date and r.end_date
  ) and not exists (
    select 1 from public.approver_delegations d
    where d.delegator_id = p_employee and absenta_private.is_delegate(d.delegator_id,d.delegate_id)
  )
$$;

create or replace function public.fn_decide_leave(p_approval uuid,p_decision text,p_note text default null,p_override boolean default false)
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

  if not coalesce(p_override,false) and approval.assigned_approver_id = actor and approval.approver_role = actor_role then
    decision_type := 'normal';
  elsif not coalesce(p_override,false) and approval.approver_role = actor_role and absenta_private.is_delegate(approval.assigned_approver_id,actor) then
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
          and a.approver_role = (select absenta_private.actor_role())
        and (
          a.assigned_approver_id = (select absenta_private.actor_id())
          or (r.status = 'pending' and a.status = 'pending' and absenta_private.is_delegate(a.assigned_approver_id, (select absenta_private.actor_id())))
          or a.acted_by_id = (select absenta_private.actor_id())
        )
      )
    )
  )
$$;

create function public.fn_review_workspace(p_request uuid default null,p_cancellations boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text := absenta_private.actor_role();
  result jsonb;
begin
  if actor_role is null or actor_role not in ('am','pm','hr','gm')
    or (p_cancellations and actor_role <> 'hr')
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  with requests as (
    select r.*, e.full_name as employee_name, u.name as unit_name
    from public.leave_requests r
    join public.employees e on e.id = r.employee_id
    join public.business_units u on u.id = e.business_unit_id
    where (p_request is null or r.id = p_request)
      and (actor_role in ('hr','gm') or exists (
        select 1 from public.leave_approvals a where a.leave_request_id = r.id and a.approver_role = actor_role
          and (a.assigned_approver_id = actor or a.acted_by_id = actor
            or (r.status = 'pending' and a.status = 'pending'
              and absenta_private.is_delegate(a.assigned_approver_id,actor)))
      ))
      and (p_request is not null or r.status = case when p_cancellations then 'cancel_requested' else 'pending' end)
      and (not p_cancellations or r.status = 'cancel_requested')
  ), decisions as (
    select a.*, r.employee_id, original.full_name as assigned_name, actual.full_name as acted_name,
      a.status = 'pending' and r.status = 'pending'
        and (r.approval_mode = 'parallel' or not exists (
          select 1 from public.leave_approvals prev where prev.leave_request_id = r.id
            and prev.sequence_order < a.sequence_order and prev.status <> 'approved'
        )) as ready,
      a.approver_role = actor_role and absenta_private.is_delegate(a.assigned_approver_id,actor) as delegated,
      actor_role in ('hr','gm') and a.approver_role in ('am','pm')
        and a.status = 'pending' and r.status = 'pending'
        and absenta_private.approver_on_leave(a.assigned_approver_id) as on_leave
    from requests r join public.leave_approvals a on a.leave_request_id = r.id
    join public.employees original on original.id = a.assigned_approver_id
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
      'acted_name',a.acted_name,'acted_at',a.acted_at,'action_type',a.action_type,
      'note',case when p_request is not null then a.note end,
      'delegated',a.delegated and a.status = 'pending','on_leave',a.on_leave,
      'can_decide',a.ready and actor <> a.employee_id
        and (a.delegated or (a.approver_role = actor_role and a.assigned_approver_id = actor)),
      'can_override',a.ready and a.on_leave and actor <> a.employee_id
    ) order by a.sequence_order) from decisions a where a.leave_request_id = r.id),'[]'::jsonb)
  ) order by r.created_at,r.id),'[]'::jsonb) into result
  from requests r;
  return result;
end
$$;

create function public.fn_delegation_workspace()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text := absenta_private.actor_role();
begin
  if actor_role is null or actor_role not in ('am','pm')
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'candidates',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'full_name',e.full_name) order by e.full_name,e.id)
      from public.employees e where e.role = actor_role and e.is_active and e.id <> actor),'[]'::jsonb),
    'delegations',coalesce((select jsonb_agg(jsonb_build_object(
      'id',d.id,'full_name',e.full_name,'start_date',d.start_date,'end_date',d.end_date,'note',d.note,
      'active_now',e.is_active and e.role = actor_role and absenta_private.local_day() between d.start_date and d.end_date,
      'eligible',e.is_active and e.role = actor_role
    ) order by d.start_date,d.id)
      from public.approver_delegations d join public.employees e on e.id = d.delegate_id
      where d.delegator_id = actor and d.is_active and d.end_date >= absenta_private.local_day()),'[]'::jsonb)
  );
end
$$;

create function public.fn_record_manual_leave(p_id uuid,p_employee uuid,p_start date,p_end date,p_duration text,p_note text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  allocations jsonb;
  request_days numeric;
  request_number text;
  previous public.leave_requests%rowtype;
begin
  if absenta_private.actor_role() is distinct from 'hr'
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_id is null or coalesce(p_note,'') !~ '[^[:space:]]'
  then raise exception 'Isi catatan cuti manual.' using errcode = '22023'; end if;
  perform 1 from public.employees where id = p_employee and is_active for no key update;
  if not found then raise exception 'Pilih karyawan aktif.' using errcode = '22023'; end if;
  select * into previous from public.leave_requests where id = p_id;
  if found then
    if previous.source = 'hr_manual' and previous.employee_id = p_employee
      and previous.start_date = p_start and previous.end_date = p_end and previous.duration_type = p_duration
      and previous.source_note = btrim(p_note) then return p_id; end if;
    raise exception 'Pencatatan sudah berubah. Muat ulang halaman.' using errcode = '22023';
  end if;
  allocations := absenta_private.working_days_by_year(p_start,p_end,p_duration);
  select sum(value::numeric) into request_days from jsonb_each_text(allocations);
  request_number := nextval('absenta_private.request_number')::text;
  insert into public.leave_requests(id,request_code,employee_id,start_date,end_date,duration_type,
    working_days,working_days_by_year,reason,status,approval_mode,source,source_note)
  select p_id,'CT-' || to_char(p_start,'YYYY') || '-' || lpad(request_number,greatest(3,length(request_number)),'0'),
    p_employee,p_start,p_end,p_duration,request_days,allocations,btrim(p_note),'pending',approval_mode,'hr_manual',btrim(p_note)
  from public.app_settings where id = 1;
  perform absenta_private.finalize_approval(p_id,actor);
  insert into public.audit_logs(actor_id,action,target_id,details)
    values (actor,'hr_manual_leave',p_id,jsonb_build_object('employee_id',p_employee,'days',request_days,'note',btrim(p_note)));
  return p_id;
end
$$;

create function public.fn_hr_leave_report(p_start date,p_end date,p_unit uuid,p_status text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if absenta_private.actor_role() is distinct from 'hr'
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end) or p_start > p_end
    or (p_status is not null and p_status not in ('pending','approved','rejected','cancelled','cancel_requested','completed'))
  then raise exception 'Filter laporan tidak valid.' using errcode = '22023'; end if;
  with report as (
    select r.request_code,e.full_name as employee_name,u.name as unit_name,r.start_date,r.end_date,r.working_days,
      case when r.status = 'approved' and r.end_date < absenta_private.local_day() then 'completed' else r.status end as status
    from public.leave_requests r join public.employees e on e.id = r.employee_id
    join public.business_units u on u.id = e.business_unit_id
    where r.start_date between p_start and p_end and (p_unit is null or u.id = p_unit)
  )
  select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(report) order by start_date,request_code),'[]'::jsonb),
    'count',count(*),'days',coalesce(sum(working_days),0)) into result
  from report where p_status is null or status = p_status;
  return result;
end
$$;

create function public.fn_gm_leave_summary()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
  local_day date := absenta_private.local_day();
begin
  if absenta_private.actor_role() is distinct from 'gm'
  then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  select jsonb_build_object(
    'pending',count(*) filter (where status = 'pending'),
    'on_leave_today',count(distinct employee_id) filter (where status in ('approved','cancel_requested')
      and local_day between start_date and end_date),
    'approved_days_this_month',coalesce(sum(working_days) filter (where status in ('approved','cancel_requested','completed')
      and start_date >= date_trunc('month',local_day)::date
      and start_date < (date_trunc('month',local_day) + interval '1 month')::date),0)
  ) into result from public.leave_requests;
  return result;
end
$$;

create function absenta_private.validate_hr_master()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
begin
  if tg_table_name = 'business_units' then
    if new.pm_employee_id is not null and (tg_op = 'INSERT' or old.pm_employee_id is distinct from new.pm_employee_id)
      and not exists (select 1 from public.employees where id = new.pm_employee_id and is_active and role = 'pm')
    then raise exception 'Pilih PM Unit yang aktif.' using errcode = '22023'; end if;
  elsif tg_table_name = 'employees' then
    if (tg_op = 'INSERT' or old.business_unit_id is distinct from new.business_unit_id)
      and not exists (select 1 from public.business_units where id = new.business_unit_id and is_active)
    then raise exception 'Pilih Bisnis Unit yang aktif.' using errcode = '22023'; end if;
    if (tg_op = 'INSERT' or old.job_title_id is distinct from new.job_title_id)
      and not exists (select 1 from public.job_titles where id = new.job_title_id and is_active)
    then raise exception 'Pilih jabatan yang aktif.' using errcode = '22023'; end if;
    if new.assigned_am_id is not null and (tg_op = 'INSERT' or old.assigned_am_id is distinct from new.assigned_am_id)
      and not exists (select 1 from public.employees where id = new.assigned_am_id and is_active and role = 'am' and id <> new.id)
    then raise exception 'Pilih AM yang aktif.' using errcode = '22023'; end if;
  end if;
  if tg_op = 'INSERT' and actor is not null then
    insert into public.audit_logs(actor_id,action,target_id,details)
      values (actor,'master_created',new.id,jsonb_build_object('table',tg_table_name));
  end if;
  return new;
end
$$;
create trigger validate_hr_unit before insert or update on public.business_units
  for each row execute function absenta_private.validate_hr_master();
create trigger validate_hr_job before insert on public.job_titles
  for each row execute function absenta_private.validate_hr_master();
create trigger validate_hr_employee before insert or update of business_unit_id,job_title_id,assigned_am_id on public.employees
  for each row execute function absenta_private.validate_hr_master();

revoke execute on function absenta_private.approver_on_leave(uuid),absenta_private.validate_hr_master() from public,anon,authenticated;
revoke execute on function public.fn_review_workspace(uuid,boolean),public.fn_delegation_workspace(),
  public.fn_record_manual_leave(uuid,uuid,date,date,text,text),public.fn_hr_leave_report(date,date,uuid,text),
  public.fn_gm_leave_summary() from public,anon,authenticated;
grant execute on function public.fn_review_workspace(uuid,boolean),public.fn_delegation_workspace(),
  public.fn_record_manual_leave(uuid,uuid,date,date,text,text),public.fn_hr_leave_report(date,date,uuid,text),
  public.fn_gm_leave_summary() to authenticated;

-- HR maintains the employee record. Its Auth link is provisioned by a trusted administrator.
revoke insert,update on public.employees from authenticated;
grant insert (employee_code,full_name,email,role,job_title_id,business_unit_id,assigned_am_id,is_active)
  on public.employees to authenticated;
grant update (employee_code,full_name,role,job_title_id,business_unit_id,assigned_am_id,is_active)
  on public.employees to authenticated;

commit;
