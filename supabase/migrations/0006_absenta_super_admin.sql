begin;

alter table public.employees
  add column is_super_admin boolean not null default false;

-- Keep the flag outside the employee API projection. The existing column-level
-- INSERT and UPDATE grants from 0004 also exclude it.
revoke select on public.employees from authenticated;
grant select (id, auth_user_id, employee_code, full_name, email, role, job_title_id,
  business_unit_id, assigned_am_id, is_active, created_at, updated_at, notification_preferences)
  on public.employees to authenticated;
grant update (is_super_admin) on public.employees to service_role;

create function absenta_private.can_manage_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.employees
    where id = (select absenta_private.actor_id()) and (role = 'hr' or is_super_admin)
  )
$$;
revoke execute on function absenta_private.can_manage_admin() from public, anon;
grant execute on function absenta_private.can_manage_admin() to authenticated;

create function public.fn_my_super_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select is_super_admin from public.employees where id = (select absenta_private.actor_id())
  ), false)
$$;
revoke execute on function public.fn_my_super_admin() from public, anon;
grant execute on function public.fn_my_super_admin() to authenticated;

alter policy app_settings_hr_read on public.app_settings to authenticated using ((select absenta_private.can_manage_admin()));
alter policy app_settings_hr_update on public.app_settings to authenticated
  using ((select absenta_private.can_manage_admin())) with check ((select absenta_private.can_manage_admin()));
alter policy units_active_read on public.business_units to authenticated
  using ((select absenta_private.actor_id()) is not null and (is_active or (select absenta_private.can_manage_admin())));
alter policy units_hr_insert on public.business_units to authenticated with check ((select absenta_private.can_manage_admin()));
alter policy units_hr_update on public.business_units to authenticated
  using ((select absenta_private.can_manage_admin())) with check ((select absenta_private.can_manage_admin()));
alter policy jobs_active_read on public.job_titles to authenticated
  using ((select absenta_private.actor_id()) is not null and (is_active or (select absenta_private.can_manage_admin())));
alter policy jobs_hr_insert on public.job_titles to authenticated with check ((select absenta_private.can_manage_admin()));
alter policy jobs_hr_update on public.job_titles to authenticated
  using ((select absenta_private.can_manage_admin())) with check ((select absenta_private.can_manage_admin()));
alter policy employee_own_or_hr_read on public.employees to authenticated
  using (id = (select absenta_private.actor_id()) or (select absenta_private.can_manage_admin()));
alter policy employee_hr_insert on public.employees to authenticated with check ((select absenta_private.can_manage_admin()));
alter policy employee_hr_update on public.employees to authenticated
  using ((select absenta_private.can_manage_admin())) with check ((select absenta_private.can_manage_admin()));
alter policy holidays_hr_insert on public.holidays to authenticated with check ((select absenta_private.can_manage_admin()));
alter policy holidays_hr_update on public.holidays to authenticated
  using ((select absenta_private.can_manage_admin())) with check ((select absenta_private.can_manage_admin()));
alter policy holidays_hr_delete on public.holidays to authenticated using ((select absenta_private.can_manage_admin()));
alter policy ledger_self_or_hr_read on public.leave_balance_ledger to authenticated
  using (employee_id = (select absenta_private.actor_id()) or (select absenta_private.can_manage_admin()));
alter policy audit_hr_gm_read on public.audit_logs to authenticated using ((select absenta_private.can_manage_admin()) or (select absenta_private.actor_role()) = 'gm');

create or replace function public.fn_record_balance(p_employee uuid,p_year integer,p_entry_type text,p_delta numeric,p_description text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
begin
  if not absenta_private.can_manage_admin() then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_entry_type is null or p_entry_type not in ('annual_quota','hr_adjustment') or p_delta is null
    or mod(p_delta,0.5) <> 0 or p_delta = 0 or (p_entry_type = 'annual_quota' and p_delta < 0)
    or nullif(btrim(p_description),'') is null
  then raise exception 'Mutasi saldo tidak valid.' using errcode = '22023'; end if;
  perform absenta_private.post_ledger(p_employee,p_year,p_entry_type,p_delta,null,btrim(p_description),actor);
  insert into public.audit_logs(actor_id,action,target_id,details)
    values (actor,p_entry_type,p_employee,jsonb_build_object('year',p_year,'delta',p_delta,'reason',btrim(p_description)));
end
$$;

create or replace function public.fn_record_manual_leave(p_id uuid,p_employee uuid,p_start date,p_end date,p_duration text,p_note text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  allocations jsonb;
  request_days numeric;
  request_number text;
  previous public.leave_requests%rowtype;
begin
  if not absenta_private.can_manage_admin()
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

create or replace function public.fn_hr_leave_report(p_start date,p_end date,p_unit uuid,p_status text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  result jsonb;
begin
  if not absenta_private.can_manage_admin()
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

create or replace function public.fn_decide_leave_cancellation(p_request uuid,p_approve boolean) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  request public.leave_requests%rowtype;
  deduction record;
  next_status text;
begin
  if not absenta_private.can_manage_admin() then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_approve is null then raise exception 'Isi keputusan pembatalan.' using errcode = '22023'; end if;
  select * into strict request from public.leave_requests where id = p_request for update;
  if request.status <> 'cancel_requested' then raise exception 'Permintaan pembatalan tidak menunggu keputusan.' using errcode = '22023'; end if;

  next_status := case when p_approve then 'cancelled' else 'approved' end;
  if p_approve then
    for deduction in select year,delta_days from public.leave_balance_ledger
      where reference_request_id = p_request and entry_type = 'leave_deduction' order by year
    loop
      perform absenta_private.post_ledger(request.employee_id,deduction.year,'cancel_refund',-deduction.delta_days,
        p_request,'Pembatalan cuti tahunan',actor);
    end loop;
    if not found then raise exception 'Mutasi pemotongan cuti tidak ditemukan.' using errcode = '23514'; end if;
  end if;
  update public.leave_requests set status = next_status where id = p_request;
  insert into public.notifications(recipient_id,title,body,type,reference_request_id) values (
    request.employee_id,'Keputusan pembatalan cuti',
    case when p_approve then 'Permintaan pembatalan disetujui.' else 'Permintaan pembatalan ditolak.' end,
    next_status,p_request
  );
  return next_status;
end
$$;

-- Cancellation management uses the admin capability. Regular review still uses employee roles.

create or replace function public.fn_review_workspace(p_request uuid default null,p_cancellations boolean default false)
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

create or replace function absenta_private.can_read_leave_attachment(p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.leave_requests where attachment_path = p_name
      and (absenta_private.can_read_request(id)
        or (status = 'cancel_requested' and absenta_private.can_manage_admin()))
  )
$$;

commit;
