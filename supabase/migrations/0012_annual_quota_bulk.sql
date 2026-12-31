begin;

create or replace function public.fn_grant_annual_quota(
  p_year integer,
  p_quota numeric default 12,
  p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  v_desc text;
  v_employee record;
  v_granted integer := 0;
  v_skipped integer := 0;
begin
  if not absenta_private.can_manage_admin() then
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;
  if p_year is null or p_year not between 1900 and 9999 then
    raise exception 'Tahun tidak valid.' using errcode = '22023';
  end if;
  if p_quota is null or p_quota <= 0 or mod(p_quota, 0.5) <> 0 then
    raise exception 'Kuota tahunan tidak valid.' using errcode = '22023';
  end if;

  v_desc := coalesce(nullif(btrim(p_description), ''), 'Kuota cuti tahunan ' || p_year::text);

  for v_employee in
    select e.id
    from public.employees e
    where e.is_active = true
    order by e.id
  loop
    if exists (
      select 1
      from public.leave_balance_ledger l
      where l.employee_id = v_employee.id
        and l.year = p_year
        and l.entry_type = 'annual_quota'
    ) then
      v_skipped := v_skipped + 1;
    else
      perform absenta_private.post_ledger(
        v_employee.id,
        p_year,
        'annual_quota',
        p_quota,
        null,
        v_desc,
        actor
      );
      v_granted := v_granted + 1;
    end if;
  end loop;

  insert into public.audit_logs(actor_id, action, target_id, details)
  values (
    actor,
    'annual_quota_bulk',
    actor,
    jsonb_build_object(
      'year', p_year,
      'quota', p_quota,
      'granted', v_granted,
      'skipped', v_skipped
    )
  );

  return jsonb_build_object(
    'year', p_year,
    'quota', p_quota,
    'granted', v_granted,
    'skipped', v_skipped
  );
end;
$$;

revoke execute on function public.fn_grant_annual_quota(integer, numeric, text) from public, anon, authenticated;
grant execute on function public.fn_grant_annual_quota(integer, numeric, text) to authenticated;

commit;
