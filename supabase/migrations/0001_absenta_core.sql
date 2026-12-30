begin;

create schema absenta_private;
revoke all on schema absenta_private from public;

create table public.app_settings (
  id smallint primary key default 1 check (id = 1),
  approval_mode text not null default 'parallel' check (approval_mode in ('parallel', 'sequential')),
  require_otp_public_balance boolean not null default true,
  default_annual_quota numeric(4,1) not null default 12 check (default_annual_quota >= 0 and mod(default_annual_quota, 0.5) = 0),
  updated_at timestamptz not null default now()
);
create table public.business_units (
  id uuid primary key default gen_random_uuid(), name text not null unique, pm_employee_id uuid,
  is_active boolean not null default true, created_at timestamptz not null default now()
);
create table public.job_titles (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  requires_am_approval boolean not null default false, is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  employee_code text not null unique, full_name text not null, email text not null unique,
  role text not null check (role in ('staff','am','pm','hr','gm')),
  job_title_id uuid not null references public.job_titles(id),
  business_unit_id uuid not null references public.business_units(id),
  assigned_am_id uuid references public.employees(id), is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.business_units add foreign key (pm_employee_id) references public.employees(id);
alter table public.app_settings
  add column default_am_id uuid references public.employees(id),
  add column approval_hr_id uuid references public.employees(id),
  add column approval_gm_id uuid references public.employees(id);

create table public.holidays (
  id uuid primary key default gen_random_uuid(), holiday_date date not null unique, name text not null,
  is_joint_leave boolean not null default false, created_by uuid references public.employees(id)
);
create sequence absenta_private.request_number;
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(), request_code text not null unique,
  employee_id uuid not null references public.employees(id),
  start_date date not null, end_date date not null check (end_date >= start_date),
  duration_type text not null check (duration_type in ('full_day','half_day_morning','half_day_afternoon')),
  working_days numeric(4,1) not null check (working_days > 0 and mod(working_days, 0.5) = 0),
  working_days_by_year jsonb not null check (jsonb_typeof(working_days_by_year) = 'object'),
  reason text not null check (btrim(reason) <> ''), attachment_path text,
  status text not null check (status in ('pending','approved','rejected','cancelled','cancel_requested','completed')),
  approval_mode text not null check (approval_mode in ('parallel','sequential')),
  source text not null default 'app' check (source in ('app','hr_manual')), source_note text, cancel_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (duration_type = 'full_day' or (start_date = end_date and working_days = 0.5))
);
create index leave_requests_employee_status on public.leave_requests(employee_id, status);
create index leave_requests_calendar on public.leave_requests(start_date, end_date)
  where status in ('approved','pending','cancel_requested');

create table public.leave_approvals (
  id uuid primary key default gen_random_uuid(),
  leave_request_id uuid not null references public.leave_requests(id),
  approver_role text not null check (approver_role in ('am','pm','hr','gm')),
  assigned_approver_id uuid not null references public.employees(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  acted_by_id uuid references public.employees(id),
  action_type text check (action_type in ('normal','delegated','hr_override','gm_override')),
  note text, acted_at timestamptz,
  sequence_order integer not null check (sequence_order between 1 and 4),
  unique (leave_request_id, approver_role), unique (leave_request_id, sequence_order)
);
create index leave_approvals_assignee on public.leave_approvals(assigned_approver_id, status);

create table public.leave_balance_ledger (
  id bigint generated always as identity primary key, employee_id uuid not null references public.employees(id),
  year integer not null check (year between 1 and 9999),
  entry_type text not null check (entry_type in ('annual_quota','leave_deduction','cancel_refund','hr_adjustment')),
  delta_days numeric(4,1) not null check (delta_days <> 0 and mod(delta_days, 0.5) = 0),
  balance_after numeric(4,1) not null check (balance_after >= 0),
  reference_request_id uuid references public.leave_requests(id),
  description text not null check (btrim(description) <> ''), created_by uuid references public.employees(id),
  created_at timestamptz not null default clock_timestamp(),
  check (
    (entry_type = 'annual_quota' and delta_days > 0 and reference_request_id is null)
    or (entry_type = 'hr_adjustment' and reference_request_id is null)
    or (entry_type = 'leave_deduction' and delta_days < 0 and reference_request_id is not null)
    or (entry_type = 'cancel_refund' and delta_days > 0 and reference_request_id is not null)
  )
);
create index leave_balance_employee_year on public.leave_balance_ledger(employee_id,year,id desc);
create unique index leave_ledger_request_mutation on public.leave_balance_ledger(reference_request_id,year,entry_type)
  where reference_request_id is not null;
create unique index leave_ledger_annual_quota on public.leave_balance_ledger(employee_id,year) where entry_type = 'annual_quota';

create table public.approver_delegations (
  id uuid primary key default gen_random_uuid(), delegator_id uuid not null references public.employees(id),
  delegate_id uuid not null references public.employees(id), start_date date not null,
  end_date date not null check (end_date >= start_date), note text,
  is_active boolean not null default true, created_at timestamptz not null default now(),
  check (delegator_id <> delegate_id)
);
create index approver_delegations_lookup on public.approver_delegations(delegator_id,delegate_id,start_date,end_date) where is_active;
create table public.notifications (
  id uuid primary key default gen_random_uuid(), recipient_id uuid not null references public.employees(id),
  title text not null, body text not null, type text not null,
  reference_request_id uuid references public.leave_requests(id), is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_recipient on public.notifications(recipient_id,created_at desc);
create table public.device_tokens (
  id uuid primary key default gen_random_uuid(), employee_id uuid not null references public.employees(id),
  platform text not null check (platform in ('windows','android')), device_name text not null,
  fcm_token text unique, last_active_at timestamptz not null default now(), is_revoked boolean not null default false
);
create index device_tokens_employee on public.device_tokens(employee_id);
create table public.public_otp_codes (
  id uuid primary key default gen_random_uuid(), employee_id uuid not null references public.employees(id),
  code_hash text not null, attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now(), expires_at timestamptz not null default (now() + interval '5 minutes'),
  consumed_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '5 minutes')
);
create index public_otp_lookup on public.public_otp_codes(employee_id,expires_at desc);
create table public.audit_logs (
  id bigint generated always as identity primary key, actor_id uuid references public.employees(id),
  action text not null, target_id uuid, details jsonb not null default '{}', created_at timestamptz not null default now()
);


create function absenta_private.actor_id() returns uuid
language sql stable security definer set search_path = ''
as $$ select id from public.employees where auth_user_id = (select auth.uid()) and is_active $$;

create function absenta_private.actor_role() returns text
language sql stable security definer set search_path = ''
as $$ select role from public.employees where id = (select absenta_private.actor_id()) $$;

create function absenta_private.local_day() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

create function absenta_private.is_delegate(p_delegator uuid, p_delegate uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.approver_delegations d
    join public.employees original on original.id = d.delegator_id and original.is_active
    join public.employees replacement on replacement.id = d.delegate_id and replacement.is_active
    where d.delegator_id = p_delegator and d.delegate_id = p_delegate and d.is_active
      and replacement.role = original.role and original.role in ('am','pm')
      and absenta_private.local_day() between d.start_date and d.end_date
  )
$$;

create function absenta_private.can_read_request(p_request uuid) returns boolean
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

create function absenta_private.working_days_by_year(p_start date, p_end date, p_duration text)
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
      and not exists (select 1 from public.holidays h where h.holiday_date = p_start + span.offset_days)
    group by 1
  ) totals;
  if allocation is null then raise exception 'Pilih rentang dengan minimal satu hari kerja.' using errcode = '22023'; end if;
  return allocation;
end
$$;

create function public.fn_calculate_working_days(start_date date, end_date date, duration_type text default 'full_day')
returns numeric language plpgsql stable security definer set search_path = ''
as $$
begin
  if absenta_private.actor_id() is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  return (select sum(value::numeric)
    from jsonb_each_text(absenta_private.working_days_by_year(start_date,end_date,duration_type)));
end
$$;

create function absenta_private.resolve_approver(p_role text, p_configured uuid, p_requester uuid, p_can_infer boolean)
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare
  candidates uuid[];
begin
  select array_agg(id) into candidates from public.employees
    where role = p_role and is_active and id <> p_requester
    and (id = p_configured or (p_configured is null and p_can_infer));
  if coalesce(cardinality(candidates),0) <> 1
  then raise exception 'Penanggung jawab % belum dikonfigurasi dengan tepat.', upper(p_role) using errcode = '22023'; end if;
  return candidates[1];
end
$$;

create function absenta_private.approval_chain(p_employee uuid)
returns table(approver_role text, assigned_approver_id uuid, sequence_order integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  requester public.employees%rowtype;
  settings public.app_settings%rowtype;
begin
  select * into requester from public.employees where id = p_employee and is_active;
  if not found or requester.role in ('hr','gm') then return; end if;
  select * into strict settings from public.app_settings where id = 1;
  if requester.role = 'staff' and (select requires_am_approval from public.job_titles where id = requester.job_title_id) then
    return query select 'am'::text, absenta_private.resolve_approver('am',coalesce(requester.assigned_am_id,settings.default_am_id),p_employee,false), 1;
  end if;
  if requester.role in ('staff','am') then
    return query select 'pm'::text, absenta_private.resolve_approver('pm',
      (select pm_employee_id from public.business_units where id = requester.business_unit_id and is_active),p_employee,false), 2;
  end if;
  return query select 'hr'::text, absenta_private.resolve_approver('hr',settings.approval_hr_id,p_employee,true), 3;
  return query select 'gm'::text, absenta_private.resolve_approver('gm',settings.approval_gm_id,p_employee,true), 4;
end
$$;

create function public.fn_build_approval_chain()
returns table(approver_role text, assigned_approver_id uuid, sequence_order integer)
language sql stable security definer set search_path = ''
as $$
  select * from absenta_private.approval_chain((select absenta_private.actor_id())) order by sequence_order
$$;

create function absenta_private.balance(p_employee uuid, p_year integer) returns numeric
language sql stable set search_path = ''
as $$
  select coalesce((select balance_after from public.leave_balance_ledger
    where employee_id = p_employee and year = p_year order by id desc limit 1),0)
$$;

create function absenta_private.reserved(p_employee uuid, p_year integer) returns numeric
language sql stable set search_path = ''
as $$
  select coalesce(sum((working_days_by_year ->> p_year::text)::numeric),0)
    from public.leave_requests where employee_id = p_employee and status = 'pending'
$$;

create function absenta_private.post_ledger(
  p_employee uuid,p_year integer,p_type text,p_delta numeric,p_request uuid,p_description text,p_actor uuid
) returns void language plpgsql security definer set search_path = ''
as $$
declare
  next_balance numeric;
begin
  perform 1 from public.employees where id = p_employee for no key update;
  next_balance := absenta_private.balance(p_employee,p_year) + p_delta;
  if next_balance < absenta_private.reserved(p_employee,p_year)
  then raise exception 'Saldo cuti tahunan tidak mencukupi.' using errcode = '23514'; end if;
  insert into public.leave_balance_ledger(employee_id,year,entry_type,delta_days,balance_after,reference_request_id,description,created_by)
  values (p_employee,p_year,p_type,p_delta,next_balance,p_request,p_description,p_actor);
end
$$;

create function absenta_private.reject_mutation() returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'Riwayat bersifat append-only.' using errcode = '42501';
end
$$;
create trigger ledger_append_only before update or delete or truncate on public.leave_balance_ledger
  for each statement execute function absenta_private.reject_mutation();
create trigger audit_append_only before update or delete or truncate on public.audit_logs
  for each statement execute function absenta_private.reject_mutation();

create function absenta_private.touch_updated_at() returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end
$$;
create trigger touch_requests before update on public.leave_requests for each row execute function absenta_private.touch_updated_at();
create trigger touch_employees before update on public.employees for each row execute function absenta_private.touch_updated_at();
create trigger touch_settings before update on public.app_settings for each row execute function absenta_private.touch_updated_at();

create function absenta_private.revoke_employee_devices() returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.is_active and not new.is_active then
    update public.device_tokens set is_revoked = true, fcm_token = null where employee_id = new.id;
  end if;
  return new;
end
$$;
create trigger revoke_employee_devices after update of is_active on public.employees
  for each row execute function absenta_private.revoke_employee_devices();

create function absenta_private.audit_routing_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  before_row jsonb := to_jsonb(old);
  after_row jsonb := to_jsonb(new);
  fields text[];
  changes jsonb;
begin
  fields := case tg_table_name
    when 'employees' then array['role','business_unit_id','job_title_id','assigned_am_id','is_active']
    when 'business_units' then array['pm_employee_id','is_active']
    when 'job_titles' then array['requires_am_approval','is_active']
    else array['approval_mode','default_am_id','approval_hr_id','approval_gm_id','require_otp_public_balance','default_annual_quota']
  end;
  select jsonb_object_agg(field,jsonb_build_object('before',before_row -> field,'after',after_row -> field))
    into changes from unnest(fields) field where before_row -> field is distinct from after_row -> field;
  if changes is not null then
    insert into public.audit_logs(actor_id,action,target_id,details) values (
      absenta_private.actor_id(),'routing_configuration',
      case when tg_table_name <> 'app_settings' then (after_row ->> 'id')::uuid end,
      jsonb_build_object('table',tg_table_name,'changes',changes)
    );
  end if;
  return new;
end
$$;
create trigger audit_employee_routing after update on public.employees for each row execute function absenta_private.audit_routing_change();
create trigger audit_unit_routing after update on public.business_units for each row execute function absenta_private.audit_routing_change();
create trigger audit_job_routing after update on public.job_titles for each row execute function absenta_private.audit_routing_change();
create trigger audit_app_routing after update on public.app_settings for each row execute function absenta_private.audit_routing_change();

create function absenta_private.finalize_approval(p_request uuid,p_actor uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  request public.leave_requests%rowtype;
  allocation record;
begin
  update public.leave_requests set status = 'approved' where id = p_request and status = 'pending'
    returning * into strict request;
  for allocation in select * from jsonb_each_text(request.working_days_by_year) loop
    perform absenta_private.post_ledger(request.employee_id,allocation.key::integer,
      'leave_deduction',-allocation.value::numeric,p_request,'Cuti tahunan',p_actor);
  end loop;
end
$$;



create function public.fn_submit_leave(
  p_start date,p_end date,p_duration text,p_reason text,p_attachment_path text default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text;
  request_id uuid := gen_random_uuid();
  allocations jsonb;
  allocation record;
  request_days numeric;
  selected_mode text;
  request_number text;
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_start < absenta_private.local_day() then raise exception 'Tanggal mulai sudah lewat.' using errcode = '22023'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'Isi alasan cuti.' using errcode = '22023'; end if;
  if p_attachment_path is not null and split_part(p_attachment_path,'/',1) <> actor::text
  then raise exception 'Lokasi lampiran tidak valid.' using errcode = '22023'; end if;

  select role into actor_role from public.employees where id = actor and is_active for no key update;
  if not found then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  allocations := absenta_private.working_days_by_year(p_start,p_end,p_duration);
  select sum(value::numeric) into request_days from jsonb_each_text(allocations);
  for allocation in select * from jsonb_each_text(allocations) loop
    if absenta_private.balance(actor,allocation.key::integer) - absenta_private.reserved(actor,allocation.key::integer) < allocation.value::numeric
    then raise exception 'Saldo cuti tahunan tidak mencukupi.' using errcode = '23514'; end if;
  end loop;

  select approval_mode into strict selected_mode from public.app_settings where id = 1;
  request_number := nextval('absenta_private.request_number')::text;
  insert into public.leave_requests(id,request_code,employee_id,start_date,end_date,duration_type,
    working_days,working_days_by_year,reason,attachment_path,status,approval_mode)
  values (request_id,'CT-' || to_char(p_start,'YYYY') || '-' || lpad(request_number,greatest(3,length(request_number)),'0'),
    actor,p_start,p_end,p_duration,request_days,allocations,btrim(p_reason),p_attachment_path,'pending',selected_mode);

  if actor_role in ('hr','gm') then
    perform absenta_private.finalize_approval(request_id,actor);
    insert into public.notifications(recipient_id,title,body,type,reference_request_id)
      select id,'Cuti tahunan tercatat','Pengajuan eksekutif langsung tercatat.','info_notice',request_id
      from public.employees where is_active and role in ('hr','gm') and id <> actor;
  else
    insert into public.leave_approvals(leave_request_id,approver_role,assigned_approver_id,sequence_order)
      select request_id, c.approver_role, c.assigned_approver_id, c.sequence_order
      from absenta_private.approval_chain(actor) c;
    insert into public.notifications(recipient_id,title,body,type,reference_request_id)
      select assigned_approver_id,'Pengajuan cuti baru','Pengajuan menunggu keputusan Anda.','approval_needed',request_id
      from public.leave_approvals a where a.leave_request_id = request_id
      and (selected_mode = 'parallel' or a.sequence_order = (
        select min(sequence_order) from public.leave_approvals where leave_request_id = request_id
      ));
  end if;
  return request_id;
end
$$;

create function public.fn_decide_leave(p_approval uuid,p_decision text,p_note text default null,p_override boolean default false)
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
  if (p_decision = 'rejected' or p_override) and nullif(btrim(p_note),'') is null
  then raise exception 'Isi alasan keputusan.' using errcode = '22023'; end if;

  select r.* into strict request from public.leave_requests r
    join public.leave_approvals a on r.id = a.leave_request_id where a.id = p_approval for update of r;
  select * into strict approval from public.leave_approvals where id = p_approval;
  if request.employee_id = actor then raise exception 'Akses ditolak.' using errcode = '42501'; end if;

  if not coalesce(p_override,false) and approval.assigned_approver_id = actor then
    decision_type := 'normal';
  elsif not coalesce(p_override,false) and absenta_private.is_delegate(approval.assigned_approver_id,actor) then
    decision_type := 'delegated';
  elsif p_override and actor_role in ('hr','gm') and approval.approver_role in ('am','pm') then
    if not exists (
      select 1 from public.leave_requests r where r.employee_id = approval.assigned_approver_id
      and r.status in ('approved','cancel_requested') and absenta_private.local_day() between r.start_date and r.end_date
    ) or exists (
      select 1 from public.approver_delegations d where d.delegator_id = approval.assigned_approver_id
        and absenta_private.is_delegate(d.delegator_id,d.delegate_id)
    ) then raise exception 'Syarat ambil alih belum terpenuhi.' using errcode = '42501'; end if;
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

create function public.fn_request_leave_cancellation(p_request uuid,p_reason text default null) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  request public.leave_requests%rowtype;
  next_status text;
begin
  if actor is null then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  select * into strict request from public.leave_requests where id = p_request and employee_id = actor for update;
  if request.status not in ('pending','approved') or request.end_date < absenta_private.local_day()
    or (request.status = 'approved' and request.start_date <= absenta_private.local_day())
  then raise exception 'Pengajuan ini tidak dapat dibatalkan.' using errcode = '22023'; end if;
  if request.status = 'approved' and nullif(btrim(p_reason),'') is null
  then raise exception 'Isi alasan pembatalan.' using errcode = '22023'; end if;

  next_status := case when request.status = 'approved' then 'cancel_requested' else 'cancelled' end;
  update public.leave_requests set status = next_status,cancel_reason = nullif(btrim(p_reason),'') where id = p_request;
  if next_status = 'cancel_requested' then
    insert into public.notifications(recipient_id,title,body,type,reference_request_id)
      select id,'Permintaan pembatalan cuti','Permintaan pembatalan memerlukan keputusan HR.','cancel_requested',p_request
      from public.employees where is_active and role = 'hr';
  end if;
  return next_status;
end
$$;

create function public.fn_decide_leave_cancellation(p_request uuid,p_approve boolean) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  request public.leave_requests%rowtype;
  deduction record;
  next_status text;
begin
  if absenta_private.actor_role() is distinct from 'hr' then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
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

create function public.fn_record_balance(p_employee uuid,p_year integer,p_entry_type text,p_delta numeric,p_description text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
begin
  if absenta_private.actor_role() is distinct from 'hr' then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_entry_type is null or p_entry_type not in ('annual_quota','hr_adjustment') or p_delta is null
    or mod(p_delta,0.5) <> 0 or p_delta = 0 or (p_entry_type = 'annual_quota' and p_delta < 0)
    or nullif(btrim(p_description),'') is null
  then raise exception 'Mutasi saldo tidak valid.' using errcode = '22023'; end if;
  perform absenta_private.post_ledger(p_employee,p_year,p_entry_type,p_delta,null,btrim(p_description),actor);
  insert into public.audit_logs(actor_id,action,target_id,details)
    values (actor,p_entry_type,p_employee,jsonb_build_object('year',p_year,'delta',p_delta,'reason',btrim(p_description)));
end
$$;



create function public.fn_set_delegation(p_delegate uuid,p_start date,p_end date,p_note text default null)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  actor_role text := absenta_private.actor_role();
  delegation uuid;
begin
  if actor is null or actor_role not in ('am','pm') then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if p_delegate = actor or not exists (select 1 from public.employees where id = p_delegate and is_active and role = actor_role)
  then raise exception 'Pilih penyetuju pengganti dengan peran yang sama.' using errcode = '22023'; end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_start < absenta_private.local_day() or p_end < p_start
  then raise exception 'Rentang delegasi tidak valid.' using errcode = '22023'; end if;

  perform 1 from public.employees where id = actor and is_active and role = actor_role for no key update;
  if not found then raise exception 'Akses ditolak.' using errcode = '42501'; end if;
  if exists (select 1 from public.approver_delegations where delegator_id = actor and is_active
      and start_date <= p_end and end_date >= p_start)
  then raise exception 'Rentang bertabrakan dengan delegasi aktif.' using errcode = '22023'; end if;
  insert into public.approver_delegations(delegator_id,delegate_id,start_date,end_date,note)
    values (actor,p_delegate,p_start,p_end,nullif(btrim(p_note),'')) returning id into delegation;
  return delegation;
end
$$;

-- Fixed projection and active-session gate form the calendar's access boundary.
-- A cancellation stays visible as approved until HR grants the refund.
create view public.v_calendar_events with (security_barrier = true) as
select r.id as leave_request_id,e.full_name as employee_name,u.name as business_unit_name,
  j.requires_am_approval and e.role = 'staff' as is_admin_group,r.start_date,r.end_date,
  r.duration_type,r.working_days,case when r.status = 'cancel_requested' then 'approved' else r.status end as status
from public.leave_requests r
join public.employees e on e.id = r.employee_id
join public.business_units u on u.id = e.business_unit_id
join public.job_titles j on j.id = e.job_title_id
where (select absenta_private.actor_id()) is not null
  and r.status in ('approved','pending','cancel_requested');

-- Reset explicit ACLs even when the Supabase project grants broad defaults.
revoke all on public.app_settings,public.business_units,public.job_titles,public.employees,
  public.holidays,public.leave_requests,public.leave_approvals,public.leave_balance_ledger,
  public.approver_delegations,public.notifications,public.device_tokens,public.public_otp_codes,
  public.audit_logs,public.v_calendar_events from public,anon,authenticated;

grant select on public.app_settings,public.business_units,public.job_titles,public.employees,
  public.holidays,public.leave_requests,public.leave_approvals,public.leave_balance_ledger,
  public.approver_delegations,public.notifications,public.device_tokens,public.audit_logs,
  public.v_calendar_events to authenticated;
grant insert,update on public.business_units,public.job_titles,public.employees to authenticated;
grant insert,update,delete on public.holidays to authenticated;
grant update (approval_mode,require_otp_public_balance,default_annual_quota,default_am_id,approval_hr_id,approval_gm_id)
  on public.app_settings to authenticated;
grant update (is_read) on public.notifications to authenticated;
grant update (is_revoked) on public.device_tokens to authenticated;
grant update (is_active) on public.approver_delegations to authenticated;
grant select on public.app_settings,public.employees,public.leave_balance_ledger,public.notifications to service_role;
grant select,insert,update,delete on public.public_otp_codes,public.device_tokens to service_role;

alter table public.app_settings enable row level security;
alter table public.business_units enable row level security;
alter table public.job_titles enable row level security;
alter table public.employees enable row level security;
alter table public.holidays enable row level security;
alter table public.leave_requests enable row level security;
alter table public.leave_approvals enable row level security;
alter table public.leave_balance_ledger enable row level security;
alter table public.approver_delegations enable row level security;
alter table public.notifications enable row level security;
alter table public.device_tokens enable row level security;
alter table public.public_otp_codes enable row level security;
alter table public.audit_logs enable row level security;

create policy app_settings_hr_read on public.app_settings for select to authenticated using ((select absenta_private.actor_role()) = 'hr');
create policy app_settings_hr_update on public.app_settings for update to authenticated
  using ((select absenta_private.actor_role()) = 'hr') with check ((select absenta_private.actor_role()) = 'hr');

create policy units_active_read on public.business_units for select to authenticated
  using ((select absenta_private.actor_id()) is not null and (is_active or (select absenta_private.actor_role()) = 'hr'));
create policy units_hr_insert on public.business_units for insert to authenticated with check ((select absenta_private.actor_role()) = 'hr');
create policy units_hr_update on public.business_units for update to authenticated
  using ((select absenta_private.actor_role()) = 'hr') with check ((select absenta_private.actor_role()) = 'hr');

create policy jobs_active_read on public.job_titles for select to authenticated
  using ((select absenta_private.actor_id()) is not null and (is_active or (select absenta_private.actor_role()) = 'hr'));
create policy jobs_hr_insert on public.job_titles for insert to authenticated with check ((select absenta_private.actor_role()) = 'hr');
create policy jobs_hr_update on public.job_titles for update to authenticated
  using ((select absenta_private.actor_role()) = 'hr') with check ((select absenta_private.actor_role()) = 'hr');

create policy employee_own_or_hr_read on public.employees for select to authenticated
  using (id = (select absenta_private.actor_id()) or (select absenta_private.actor_role()) = 'hr');
create policy employee_hr_insert on public.employees for insert to authenticated with check ((select absenta_private.actor_role()) = 'hr');
create policy employee_hr_update on public.employees for update to authenticated
  using ((select absenta_private.actor_role()) = 'hr') with check ((select absenta_private.actor_role()) = 'hr');

create policy holidays_active_read on public.holidays for select to authenticated using ((select absenta_private.actor_id()) is not null);
create policy holidays_hr_insert on public.holidays for insert to authenticated with check ((select absenta_private.actor_role()) = 'hr');
create policy holidays_hr_update on public.holidays for update to authenticated
  using ((select absenta_private.actor_role()) = 'hr') with check ((select absenta_private.actor_role()) = 'hr');
create policy holidays_hr_delete on public.holidays for delete to authenticated using ((select absenta_private.actor_role()) = 'hr');

create policy requests_scope_read on public.leave_requests for select to authenticated using (absenta_private.can_read_request(id));
create policy approval_scope_read on public.leave_approvals for select to authenticated using (absenta_private.can_read_request(leave_request_id));

create policy ledger_self_or_hr_read on public.leave_balance_ledger for select to authenticated
  using (employee_id = (select absenta_private.actor_id()) or (select absenta_private.actor_role()) = 'hr');
create policy delegations_scope_read on public.approver_delegations for select to authenticated
  using (delegator_id = (select absenta_private.actor_id()) or delegate_id = (select absenta_private.actor_id())
    or (select absenta_private.actor_role()) in ('hr','gm'));
create policy delegations_own_revoke on public.approver_delegations for update to authenticated
  using (delegator_id = (select absenta_private.actor_id()))
  with check (delegator_id = (select absenta_private.actor_id()) and not is_active);

create policy notifications_own_read on public.notifications for select to authenticated using (recipient_id = (select absenta_private.actor_id()));
create policy notifications_own_update on public.notifications for update to authenticated
  using (recipient_id = (select absenta_private.actor_id())) with check (recipient_id = (select absenta_private.actor_id()));
create policy devices_own_read on public.device_tokens for select to authenticated using (employee_id = (select absenta_private.actor_id()));
create policy devices_own_revoke on public.device_tokens for update to authenticated
  using (employee_id = (select absenta_private.actor_id())) with check (employee_id = (select absenta_private.actor_id()) and is_revoked);
create policy otp_service_only on public.public_otp_codes for all to service_role using (true) with check (true);
create policy audit_hr_gm_read on public.audit_logs for select to authenticated using ((select absenta_private.actor_role()) in ('hr','gm'));

revoke execute on all functions in schema absenta_private from public,anon,authenticated;
grant execute on function absenta_private.actor_id(),absenta_private.actor_role(),absenta_private.can_read_request(uuid) to authenticated;
revoke execute on function public.fn_calculate_working_days(date,date,text),public.fn_build_approval_chain(),
  public.fn_submit_leave(date,date,text,text,text),public.fn_decide_leave(uuid,text,text,boolean),
  public.fn_request_leave_cancellation(uuid,text),public.fn_decide_leave_cancellation(uuid,boolean),
  public.fn_record_balance(uuid,integer,text,numeric,text),public.fn_set_delegation(uuid,date,date,text)
  from public,anon,authenticated;
grant execute on function public.fn_calculate_working_days(date,date,text),public.fn_build_approval_chain(),
  public.fn_submit_leave(date,date,text,text,text),public.fn_decide_leave(uuid,text,text,boolean),
  public.fn_request_leave_cancellation(uuid,text),public.fn_decide_leave_cancellation(uuid,boolean),
  public.fn_record_balance(uuid,integer,text,numeric,text),public.fn_set_delegation(uuid,date,date,text)
  to authenticated;

commit;
