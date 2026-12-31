begin;

create or replace function public.fn_import_employees_csv(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := absenta_private.actor_id();
  v_row jsonb;
  v_idx bigint;
  v_code text;
  v_full_name text;
  v_email text;
  v_role text;
  v_job_name text;
  v_unit_name text;
  v_is_active boolean;
  v_job_id uuid;
  v_unit_id uuid;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  if not absenta_private.can_manage_admin() then
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Data impor CSV harus berupa array.' using errcode = '22023';
  end if;

  if jsonb_array_length(p_rows) > 500 then
    raise exception 'Maksimal 500 baris per impor CSV.' using errcode = '22023';
  end if;

  for v_row, v_idx in
    select elem, ord
    from jsonb_array_elements(p_rows) with ordinality as t(elem, ord)
  loop
    v_code := btrim(coalesce(v_row->>'employee_code', ''));
    v_full_name := btrim(coalesce(v_row->>'full_name', ''));
    v_email := lower(btrim(coalesce(v_row->>'email', '')));
    v_role := lower(btrim(coalesce(v_row->>'role', '')));
    v_job_name := btrim(coalesce(v_row->>'job_title_name', ''));
    v_unit_name := btrim(coalesce(v_row->>'business_unit_name', ''));
    v_is_active := case
      when jsonb_typeof(v_row->'is_active') = 'boolean' then (v_row->>'is_active')::boolean
      when lower(btrim(coalesce(v_row->>'is_active', ''))) in ('false', '0', 'tidak', 'no', 'nonaktif', 'inactive') then false
      else true
    end;

    if v_code = '' or v_full_name = '' or v_email = '' or v_job_name = '' or v_unit_name = '' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', v_idx,
        'code', v_code,
        'message', 'Kolom wajib belum lengkap.'
      ));
      continue;
    end if;

    if position('@' in v_email) <= 1 or v_email ~ '[[:space:]]' then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', v_idx,
        'code', v_code,
        'message', 'Format email tidak valid.'
      ));
      continue;
    end if;

    if v_role not in ('staff', 'am', 'pm', 'hr', 'gm') then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', v_idx,
        'code', v_code,
        'message', 'Peran tidak valid.'
      ));
      continue;
    end if;

    select j.id into v_job_id
    from public.job_titles j
    where lower(btrim(j.name)) = lower(v_job_name)
      and j.is_active = true
    limit 1;

    if v_job_id is null then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', v_idx,
        'code', v_code,
        'message', 'Jabatan aktif tidak ditemukan: ' || v_job_name
      ));
      continue;
    end if;

    select u.id into v_unit_id
    from public.business_units u
    where lower(btrim(u.name)) = lower(v_unit_name)
      and u.is_active = true
    limit 1;

    if v_unit_id is null then
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'row', v_idx,
        'code', v_code,
        'message', 'Bisnis unit aktif tidak ditemukan: ' || v_unit_name
      ));
      continue;
    end if;

    if exists (
      select 1
      from public.employees e
      where lower(e.employee_code) = lower(v_code)
         or lower(e.email) = lower(v_email)
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    begin
      insert into public.employees(
        employee_code,
        full_name,
        email,
        role,
        job_title_id,
        business_unit_id,
        is_active
      )
      values (
        v_code,
        v_full_name,
        v_email,
        v_role,
        v_job_id,
        v_unit_id,
        v_is_active
      );
      v_inserted := v_inserted + 1;
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
      when others then
        v_errors := v_errors || jsonb_build_array(jsonb_build_object(
          'row', v_idx,
          'code', v_code,
          'message', sqlerrm
        ));
    end;
  end loop;

  insert into public.audit_logs(actor_id, action, target_id, details)
  values (
    actor,
    'employees_csv_import',
    actor,
    jsonb_build_object(
      'inserted', v_inserted,
      'skipped', v_skipped,
      'errors', jsonb_array_length(v_errors)
    )
  );

  return jsonb_build_object(
    'inserted', v_inserted,
    'skipped', v_skipped,
    'errors', v_errors
  );
end;
$$;

create or replace function public.fn_send_overdue_approval_reminders(p_hours integer default 48)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_step record;
  v_recipient uuid;
  v_reminded integer := 0;
  v_skipped integer := 0;
begin
  if not (
    absenta_private.can_manage_admin()
    or (auth.uid() is null and current_user in ('postgres', 'supabase_admin'))
  ) then
    raise exception 'Akses ditolak.' using errcode = '42501';
  end if;

  if p_hours is null or p_hours not between 1 and 720 then
    raise exception 'Batas jam pengingat harus antara 1 dan 720.' using errcode = '22023';
  end if;

  for v_step in
    select
      r.id as request_id,
      r.request_code,
      r.employee_id,
      e.full_name as employee_name,
      a.assigned_approver_id
    from public.leave_approvals a
    join public.leave_requests r on r.id = a.leave_request_id
    join public.employees e on e.id = r.employee_id
    where r.status = 'pending'
      and a.status = 'pending'
      and (
        r.approval_mode = 'parallel'
        or not exists (
          select 1
          from public.leave_approvals prev
          where prev.leave_request_id = r.id
            and prev.sequence_order < a.sequence_order
            and prev.status <> 'approved'
        )
      )
      and (
        case
          when r.approval_mode = 'sequential' then coalesce(
            (
              select max(prev.acted_at)
              from public.leave_approvals prev
              where prev.leave_request_id = r.id
                and prev.sequence_order < a.sequence_order
            ),
            r.created_at
          )
          else r.created_at
        end
      ) <= clock_timestamp() - make_interval(hours => p_hours)
    order by r.created_at, a.sequence_order
  loop
    for v_recipient in
      select distinct u.recipient_id
      from (
        select v_step.assigned_approver_id as recipient_id
        union
        select d.delegate_id as recipient_id
        from public.approver_delegations d
        where d.delegator_id = v_step.assigned_approver_id
          and d.is_active = true
          and absenta_private.local_day() between d.start_date and d.end_date
      ) u
      join public.employees rec on rec.id = u.recipient_id and rec.is_active = true
      where u.recipient_id <> v_step.employee_id
    loop
      if exists (
        select 1
        from public.notifications n
        where n.recipient_id = v_recipient
          and n.reference_request_id = v_step.request_id
          and n.type = 'approval_reminder'
          and n.created_at >= clock_timestamp() - interval '24 hours'
      ) then
        v_skipped := v_skipped + 1;
      else
        insert into public.notifications(recipient_id, title, body, type, reference_request_id)
        values (
          v_recipient,
          'Pengingat persetujuan cuti',
          'Pengajuan ' || v_step.request_code || ' (' || v_step.employee_name || ') menunggu keputusan Anda lebih dari ' || p_hours::text || ' jam.',
          'approval_reminder',
          v_step.request_id
        );
        v_reminded := v_reminded + 1;
      end if;
    end loop;
  end loop;

  return jsonb_build_object(
    'reminded', v_reminded,
    'skipped', v_skipped,
    'hours', p_hours
  );
end;
$$;

revoke execute on function public.fn_import_employees_csv(jsonb) from public, anon, authenticated;
grant execute on function public.fn_import_employees_csv(jsonb) to authenticated;

revoke execute on function public.fn_send_overdue_approval_reminders(integer) from public, anon, authenticated;
grant execute on function public.fn_send_overdue_approval_reminders(integer) to authenticated;

commit;
