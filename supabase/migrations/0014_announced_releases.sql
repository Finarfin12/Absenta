begin;

create table if not exists public.announced_releases (
  version text primary key,
  title text not null,
  body text not null,
  notified_count integer not null default 0,
  announced_at timestamptz not null default now()
);

alter table public.announced_releases enable row level security;

create or replace function public.fn_announce_app_update(
  p_version text,
  p_title text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version text := btrim(coalesce(p_version, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_claimed text;
  v_count integer := 0;
begin
  if v_version = '' or v_title = '' or v_body = '' then
    raise exception 'Version, title, and body are required.' using errcode = '22023';
  end if;

  insert into public.announced_releases (version, title, body)
  values (v_version, v_title, v_body)
  on conflict (version) do nothing
  returning version into v_claimed;

  if v_claimed is null then
    return jsonb_build_object(
      'announced', false,
      'already_announced', true,
      'version', v_version,
      'notified_employees', 0
    );
  end if;

  insert into public.notifications (recipient_id, type, title, body, is_read)
  select e.id, 'app_update', v_title, v_body, false
  from public.employees e
  where e.is_active = true;

  get diagnostics v_count = row_count;

  update public.announced_releases
  set notified_count = v_count
  where version = v_version;

  return jsonb_build_object(
    'announced', true,
    'already_announced', false,
    'version', v_version,
    'notified_employees', v_count
  );
end;
$$;

revoke all on table public.announced_releases from public, anon, authenticated;
revoke execute on function public.fn_announce_app_update(text, text, text) from public, anon, authenticated;
grant execute on function public.fn_announce_app_update(text, text, text) to service_role;

commit;
