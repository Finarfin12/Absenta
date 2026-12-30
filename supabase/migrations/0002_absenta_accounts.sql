begin;

alter table public.device_tokens add column auth_session_id uuid unique;
alter table public.public_otp_codes add column purpose text not null default 'balance'
  check (purpose in ('balance', 'recovery'));
alter table public.employees add column notification_preferences jsonb not null
  default '{"inapp":true,"windows":true,"android":true}';

create or replace function absenta_private.actor_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from public.employees e
  where e.auth_user_id = (select auth.uid()) and e.is_active
    and (
      (select auth.jwt()->>'session_id') is null
      or exists (select from auth.sessions s where s.user_id = e.auth_user_id
        and s.id::text = (select auth.jwt()->>'session_id'))
    )
    and not exists (
      select from public.device_tokens d
      where d.employee_id = e.id and d.is_revoked
        and d.auth_session_id::text = (select auth.jwt()->>'session_id')
    )
$$;

create function public.fn_register_device(p_platform text, p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  employee uuid := absenta_private.actor_id();
  auth_session uuid := nullif(auth.jwt()->>'session_id', '')::uuid;
  device uuid;
begin
  if employee is null or auth_session is null then
    raise exception 'Session unavailable' using errcode = '42501';
  end if;
  insert into public.device_tokens (employee_id, auth_session_id, platform, device_name)
  values (employee, auth_session, p_platform, left(btrim(p_name), 80))
  on conflict (auth_session_id) do update set last_active_at = now()
    where not device_tokens.is_revoked and device_tokens.employee_id = employee
  returning id into device;
  if device is null then
    raise exception 'Session unavailable' using errcode = '42501';
  end if;
  return device;
end;
$$;

revoke update (is_revoked) on public.device_tokens from authenticated;
drop policy devices_own_read on public.device_tokens;
create function absenta_private.is_current_auth_session(p_session uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select from auth.sessions where id = p_session and user_id = (select auth.uid()))
$$;
revoke execute on function absenta_private.is_current_auth_session(uuid) from public,anon,authenticated;
grant execute on function absenta_private.is_current_auth_session(uuid) to authenticated;
create policy devices_own_read on public.device_tokens for select to authenticated
  using (employee_id = (select absenta_private.actor_id())
    and not is_revoked and absenta_private.is_current_auth_session(auth_session_id));

create function public.fn_revoke_device(p_device uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare session_to_revoke uuid;
begin
  update public.device_tokens set is_revoked = true, fcm_token = null
  where id = p_device and employee_id = absenta_private.actor_id() and not is_revoked
  returning auth_session_id into session_to_revoke;
  if not found then return false; end if;
  delete from auth.sessions where id = session_to_revoke and user_id = auth.uid();
  return true;
end;
$$;

create function public.fn_set_notifications(p_inapp boolean, p_windows boolean, p_android boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare preferences jsonb;
begin
  if p_inapp is null or p_windows is null or p_android is null then
    raise exception 'Invalid preferences' using errcode = '22023';
  end if;
  update public.employees
  set notification_preferences = jsonb_build_object('inapp',p_inapp,'windows',p_windows,'android',p_android)
  where id = absenta_private.actor_id() returning notification_preferences into preferences;
  if preferences is null then
    raise exception 'Session unavailable' using errcode = '42501';
  end if;
  return preferences;
end;
$$;

create function public.fn_employee_auth(p_code text)
returns table (id uuid, auth_user_id uuid, full_name text, email text, confirmed_email text, is_active boolean)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.auth_user_id, e.full_name, u.email,
    case when u.email_confirmed_at is not null then u.email else null end, e.is_active
  from public.employees e left join auth.users u on u.id = e.auth_user_id
  where e.employee_code = p_code
$$;

create function public.fn_public_balance(p_employee uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'quota', coalesce(sum(l.delta_days) filter (where l.entry_type = 'annual_quota'), 0),
    'used', -coalesce(sum(l.delta_days) filter (where l.entry_type in ('leave_deduction','cancel_refund')), 0),
    'pending', absenta_private.reserved(e.id, extract(year from absenta_private.local_day())::int),
    'available', absenta_private.balance(e.id, extract(year from absenta_private.local_day())::int)
      - absenta_private.reserved(e.id, extract(year from absenta_private.local_day())::int))
  from public.employees e
  left join public.leave_balance_ledger l on l.employee_id = e.id
    and l.year = extract(year from absenta_private.local_day())::int
  where e.id = p_employee and e.is_active
  group by e.id
$$;

create function public.fn_issue_public_otp(p_id uuid, p_employee uuid, p_hash text, p_purpose text)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_employee::text, 0));
  if not exists (select from public.employees where id = p_employee and is_active)
    or exists (select from public.public_otp_codes where employee_id = p_employee
      and purpose = p_purpose and created_at > now() - interval '60 seconds')
    or (select count(*) from public.public_otp_codes where employee_id = p_employee and purpose = p_purpose
      and created_at > now() - interval '1 hour') >= 5 then
    return false;
  end if;
  delete from public.public_otp_codes where employee_id = p_employee and created_at < now() - interval '1 day';
  update public.public_otp_codes set consumed_at = now()
    where employee_id = p_employee and purpose = p_purpose and expires_at > now() and consumed_at is null;
  insert into public.public_otp_codes (id, employee_id, code_hash, purpose) values (p_id, p_employee, p_hash, p_purpose);
  return true;
end;
$$;

create function public.fn_verify_public_otp(p_id uuid, p_hash text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare challenge public.public_otp_codes%rowtype;
begin
  select * into challenge from public.public_otp_codes where id = p_id and purpose = 'balance' for update;
  if not found or challenge.expires_at <= now() or challenge.consumed_at is not null or challenge.attempts >= 5 then
    return null;
  end if;
  if challenge.code_hash is distinct from p_hash then
    update public.public_otp_codes set attempts = attempts + 1 where id = p_id;
    return null;
  end if;
  update public.public_otp_codes set consumed_at = now() where id = p_id;
  return public.fn_public_balance(challenge.employee_id);
end;
$$;

revoke execute on function public.fn_register_device(text,text), public.fn_revoke_device(uuid),
  public.fn_set_notifications(boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.fn_register_device(text,text), public.fn_revoke_device(uuid),
  public.fn_set_notifications(boolean,boolean,boolean) to authenticated;
revoke execute on function public.fn_employee_auth(text), public.fn_public_balance(uuid),
  public.fn_issue_public_otp(uuid,uuid,text,text), public.fn_verify_public_otp(uuid,text) from public,anon,authenticated;
grant execute on function public.fn_employee_auth(text), public.fn_public_balance(uuid),
  public.fn_issue_public_otp(uuid,uuid,text,text), public.fn_verify_public_otp(uuid,text) to service_role;

commit;
