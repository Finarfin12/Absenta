begin;

-- The inbox is readable only under the recipient policy from 0001.
-- Use RPCs for the two read operations and keep push tokens server-side.
revoke update (is_read) on public.notifications from authenticated;
drop policy notifications_own_update on public.notifications;
revoke select on public.device_tokens from authenticated;
grant select (id, employee_id, platform, device_name, last_active_at, is_revoked)
  on public.device_tokens to authenticated;

create index notifications_recipient_unread
  on public.notifications (recipient_id, created_at desc, id desc) where not is_read;

create function public.fn_read_notification(p_notification uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.notifications set is_read = true
  where id = p_notification and not is_read and recipient_id = (select absenta_private.actor_id());
$$;

create function public.fn_read_all_notifications()
returns void language sql security definer set search_path = ''
as $$
  update public.notifications set is_read = true
  where not is_read and recipient_id = (select absenta_private.actor_id());
$$;

create function public.fn_register_android_push(p_token text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  session_id uuid := nullif(auth.jwt()->>'session_id','')::uuid;
  device uuid;
begin
  if p_token is not null and (length(p_token) not between 1 and 4096 or p_token ~ '[[:space:]]') then
    raise exception 'Invalid device token' using errcode = '22023';
  end if;
  if p_token is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_token, 0));
  end if;
  select id into device from public.device_tokens
  where employee_id = actor and auth_session_id = session_id and platform = 'android' and not is_revoked
  for update;
  if device is null then
    raise exception 'Android session unavailable' using errcode = '42501';
  end if;
  if p_token is not null then
    -- An app reinstall or sign-in on the same hardware may reuse the token.
    update public.device_tokens set fcm_token = null
    where fcm_token = p_token and id <> device;
  end if;
  update public.device_tokens set fcm_token = p_token, last_active_at = now()
  where id = device and not is_revoked;
end
$$;

create function public.fn_android_push_targets(p_recipient uuid)
returns table (device_id uuid, token text)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.fcm_token
  from public.device_tokens d
  join public.employees e on e.id = d.employee_id
  join auth.sessions s on s.id = d.auth_session_id and s.user_id = e.auth_user_id
  where d.employee_id = p_recipient and e.is_active
    and e.notification_preferences->>'android' is distinct from 'false'
    and d.platform = 'android' and not d.is_revoked and d.fcm_token is not null
  order by d.last_active_at desc, d.id;
$$;

create function public.fn_clear_invalid_android_push(p_device uuid, p_token text)
returns void language sql security definer set search_path = ''
as $$
  update public.device_tokens set fcm_token = null
  where id = p_device and platform = 'android' and fcm_token = p_token;
$$;

revoke execute on function public.fn_read_notification(uuid), public.fn_read_all_notifications(),
  public.fn_register_android_push(text), public.fn_android_push_targets(uuid),
  public.fn_clear_invalid_android_push(uuid,text) from public,anon,authenticated;
grant execute on function public.fn_read_notification(uuid), public.fn_read_all_notifications(),
  public.fn_register_android_push(text) to authenticated;
grant execute on function public.fn_android_push_targets(uuid), public.fn_clear_invalid_android_push(uuid,text)
  to service_role;

do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime')
    and not exists (select from pg_publication_tables where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'notifications')
  then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;

-- Configure an INSERT Database Webhook for public.notifications after deployment.
-- The Edge Function uses only record.id and re-reads the notification server-side.
commit;
