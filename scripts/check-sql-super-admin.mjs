import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function checkSuperAdmin({ conn, asAuth, scalar, people, year, date, unit, job, submit, decide, approval, cancel, pass }) {
  const owner = { id: randomUUID(), auth: randomUUID() }
  const colleague = { auth: randomUUID() }
  const call = (person, sql, args) => asAuth(conn, person, client => scalar(client, sql, args))
  for (const [person, email] of [[owner, 'test-owner@example.test'], [colleague, 'test-colleague@example.test']]) {
    await conn.query('insert into auth.users (id,email) values ($1,$2)', [person.auth, email])
  }
  await conn.query(`insert into public.employees(id,auth_user_id,employee_code,full_name,email,role,job_title_id,business_unit_id)
    values ($1,$2,'KON-001','TEST Owner','test-owner@example.test','staff',$3,$4)`, [owner.id, owner.auth, job, unit])
  const myFlag = person => call(person, 'select public.fn_my_super_admin() as value')
  assert.equal(await myFlag(owner), false)
  await conn.query('set role service_role')
  try {
    assert.equal((await conn.query('update public.employees set is_super_admin=true where id=$1', [owner.id])).rowCount, 1)
  } finally { await conn.query('reset role') }
  assert.equal(await myFlag(owner), true)
  assert.equal(await myFlag(people.hr), false)
  assert.equal(await myFlag(people.staff), false)
  assert.equal(await call(owner, 'select role as value from public.employees where id=$1', [owner.id]), 'staff')

  for (const person of [people.staff, people.hr, owner]) {
    for (const [sql, args] of [
      ['select is_super_admin as value from public.employees where id=$1', [owner.id]],
      ['update public.employees set is_super_admin=false where id=$1', [owner.id]],
      ['update public.employees set is_super_admin=true where auth_user_id=$1', [person.auth]],
      [`insert into public.employees (employee_code,full_name,email,role,job_title_id,business_unit_id,is_super_admin)
        values ('OPS-BLOCK','TEST Denied','test-denied@example.test','staff',$1,$2,true)`, [job,unit]],
    ]) {
      await assert.rejects(() => asAuth(conn, person, c => c.query(sql, args)), { code: '42501' })
    }
  }
  await conn.query('set role anon')
  try {
    await assert.rejects(() => conn.query('select public.fn_my_super_admin()'), { code: '42501' })
  } finally { await conn.query('reset role') }

  const newUnit = await call(owner,
    "insert into public.business_units(name,pm_employee_id) values ('TEST Admin Unit',$1) returning id as value", [people.pm.id])
  const newJob = await call(owner, "insert into public.job_titles(name) values ('TEST Admin Job') returning id as value")
  for (const [table, id] of [['business_units',newUnit], ['job_titles',newJob]]) {
    assert.equal(await call(owner, `update public.${table} set is_active=false where id=$1 returning is_active as value`, [id]), false)
    assert.equal(await call(people.staff, `select count(*)::int as value from public.${table} where id=$1`, [id]), 0)
    assert.equal(await call(owner, `select count(*)::int as value from public.${table} where id=$1`, [id]), 1)
    await asAuth(conn, owner, c => c.query(`update public.${table} set is_active=true where id=$1`, [id]))
  }
  colleague.id = await call(owner, `insert into public.employees(employee_code,full_name,email,role,job_title_id,business_unit_id)
    values ('OPS-001','TEST Colleague','test-colleague@example.test','staff',$1,$2) returning id as value`, [newJob,newUnit])
  await conn.query('update public.employees set auth_user_id=$1 where id=$2', [colleague.auth,colleague.id])
  assert.equal(await call(owner, "update public.employees set employee_code='OPS-002' where id=$1 returning employee_code as value", [colleague.id]), 'OPS-002')
  assert.equal(await call(owner, 'select auth_user_id as value from public.employees where id=$1', [owner.id]), owner.auth)
  const holiday = await call(owner, "insert into public.holidays(holiday_date,name) values ($1::date+3,'TEST Admin Holiday') returning id as value", [date])
  assert.equal(await call(owner, 'update public.holidays set is_joint_leave=true where id=$1 returning is_joint_leave as value', [holiday]), true)
  assert.equal(await call(owner, 'delete from public.holidays where id=$1 returning id as value', [holiday]), holiday)
  assert.equal(await call(owner, "update public.app_settings set approval_mode='sequential' returning approval_mode as value"), 'sequential')
  assert.equal(await call(owner, 'select approval_mode as value from public.app_settings'), 'sequential')
  assert.equal(await call(people.staff, 'select count(*)::int as value from public.app_settings'), 0)

  for (const person of [owner,colleague]) {
    await call(owner, "select public.fn_record_balance($1,$2,'hr_adjustment',2,'TEST Admin Balance') as value", [person.id, year])
  }
  assert.equal(await call(owner, "select delta_days::int as value from public.leave_balance_ledger where employee_id=$1 and entry_type='hr_adjustment'", [colleague.id]), 2)
  const manual = randomUUID()
  assert.equal(await call(owner, "select public.fn_record_manual_leave($1,$2,$3,$3,'half_day_afternoon','TEST Manual') as value",
    [manual,colleague.id,date]), manual)
  assert.equal(await call(owner, "select count(*)::int as value from public.audit_logs where target_id=$1 and action='hr_manual_leave'", [manual]), 1)
  const report = await call(owner, "select public.fn_hr_leave_report($1,$1,$2,'approved') as value", [date,newUnit])
  assert.equal(report.count, 1)
  assert.equal(report.rows[0].employee_name, 'TEST Colleague')
  assert.equal(Object.hasOwn(report.rows[0], 'is_super_admin'), false)

  const workspace = (person, id, cancellations) => call(person,
    'select public.fn_review_workspace($1,$2) as value', [id,cancellations])
  assert.equal(await cancel(colleague,manual,'TEST Cancellation'), 'cancel_requested')
  const [cancellation] = await workspace(owner,manual,true)
  assert.equal(cancellation.id, manual)
  assert.equal(await call(owner, 'select public.fn_decide_leave_cancellation($1,true) as value', [manual]), 'cancelled')

  const chain = await call(owner, `select jsonb_agg(jsonb_build_array(approver_role,assigned_approver_id)
    order by sequence_order) as value from public.fn_build_approval_chain()`)
  const expected = ['pm','hr','gm'].map(role => [role, people[role].id])
  assert.deepEqual(chain, expected)
  const own = await submit(owner,'half_day_morning')
  const attachment = colleague.id + '/' + randomUUID() + '.pdf'
  await asAuth(conn, colleague, c => c.query(
    "insert into storage.objects(bucket_id,name) values ('leave-attachments',$1)", [attachment]))
  const other = await call(colleague,
    "select public.fn_submit_leave($1,$1,'half_day_morning','TEST With Attachment',$2) as value", [date,attachment])
  for (const request of [own, other]) {
    assert.deepEqual(await scalar(conn, `select jsonb_agg(jsonb_build_array(approver_role,assigned_approver_id)
      order by sequence_order) as value from public.leave_approvals where leave_request_id=$1`, [request]), expected)
  }
  assert.equal(await scalar(conn, 'select status as value from public.leave_requests where id=$1', [own]), 'pending')
  await assert.rejects(() => workspace(owner,other,false), { code:'42501' })
  await assert.rejects(() => workspace(owner,other,null), { code:'42501' })
  assert.deepEqual(await workspace(owner,other,true), [])
  assert.equal(await call(owner, 'select count(*)::int as value from public.leave_approvals where leave_request_id=$1', [other]), 0)
  const attachmentAccess = () => call(owner, 'select count(*)::int as value from storage.objects where name=$1', [attachment])
  assert.equal(await attachmentAccess(), 0)
  const hrStep = await approval(other,'hr')
  await decide(conn,people.pm,await approval(other,'pm'))
  await assert.rejects(() => decide(conn,owner,hrStep), { code:'42501' })
  assert.equal((await workspace(people.hr,other,false))[0].approvals.find(step => step.id === hrStep).can_decide, true)
  await decide(conn,people.hr,hrStep)
  assert.equal(await decide(conn,people.gm,await approval(other,'gm')), 'approved')
  assert.equal(await cancel(colleague,other,'TEST Attached Cancellation'), 'cancel_requested')
  assert.equal((await workspace(owner,other,true))[0].attachment_path, attachment)
  assert.equal(await attachmentAccess(), 1)
  assert.equal(await call(owner, 'select public.fn_decide_leave_cancellation($1,true) as value', [other]), 'cancelled')
  assert.equal(await attachmentAccess(), 0)
  const calendar = await call(colleague, "select public.fn_leave_calendar($1,$1,'all') as value", [date])
  assert.ok(!JSON.stringify(calendar).includes('is_super_admin'))

  await conn.query('update public.employees set is_active=false where id=$1', [owner.id])
  assert.equal(await myFlag(owner), false)
  assert.equal(await call(owner, 'select count(*)::int as value from public.app_settings'), 0)
  await assert.rejects(() => call(owner, 'select public.fn_hr_leave_report($1,$1,$2,null) as value', [date,newUnit]), { code:'42501' })
  await asAuth(conn, people.hr, c => c.query("update public.app_settings set approval_mode='parallel'"))
  pass('T-14 staff admin master/settings/ledger/manual/report/cancellation, real PM/HR/GM routing, private immutable flag, inactive denial')
}
