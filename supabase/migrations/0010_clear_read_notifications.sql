begin;

-- Allow an authenticated employee to clear only their own already-read notifications.
-- Mirrors fn_read_all_notifications(): uses absenta_private.actor_id() with empty search_path.
create or replace function public.fn_clear_read_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select absenta_private.actor_id());
  deleted_count integer := 0;
begin
  if actor is null then
    return 0;
  end if;

  delete from public.notifications
  where recipient_id = actor
    and is_read = true;

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke execute on function public.fn_clear_read_notifications() from public, anon, authenticated;
grant execute on function public.fn_clear_read_notifications() to authenticated;

commit;
