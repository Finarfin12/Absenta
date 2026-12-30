import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function checkApprovals({ conn, db, asAuth, scalar, people, year, date, job, submit, decide, approval, cancel, pass }) {
  const call = (person, sql, args, client = conn) => asAuth(client, person, c => scalar(c, sql, args))
  const queue = (person, id = null, cancellations = false) => call(person,
    'select public.fn_review_workspace($1,$2) as value', [id,cancellations])
  const approve = async (id, roles) => {
    for (const role of roles) await decide(conn,people[role],await approval(id,role))
  }
  const countEntry = (id, type) => scalar(conn,
    'select count(*)::int as value from public.leave_balance_ledger where reference_request_id=$1 and entry_type=$2',[id,type])
  const includes = (rows, id) => rows.some(row => row.id === id)

  const regular = await submit(people.staff,'half_day_morning')
  const admin = await submit(people.admin,'half_day_afternoon')
  const pm = await queue(people.pm)
  assert.ok(includes(pm,regular) && includes(pm,admin))
  assert.deepEqual(await queue(people.pm2,regular),[])
  assert.deepEqual(await queue(people.am,regular),[])
  for (const role of ['hr','gm']) assert.ok(includes(await queue(people[role]),regular))
  assert.deepEqual(pm.find(row => row.id === regular).approvals.map(row => row.role),['pm','hr','gm'])
  assert.deepEqual((await queue(people.am,admin))[0].approvals.map(row => row.role),['am','pm','hr','gm'])
  assert.equal(pm.find(row => row.id === regular).reason,null)
  await assert.rejects(() => queue(people.staff,regular),{code:'42501'})
  const pmApproval = await approval(regular,'pm')
  await assert.rejects(() => decide(conn,people.pm,pmApproval,'rejected',' \t  '),{code:'22023'})
  await approve(regular,['pm','hr','gm'])
  await approve(admin,['am','pm','hr','gm'])
  assert.equal(await countEntry(regular,'leave_deduction'),1)
  assert.equal(await countEntry(admin,'leave_deduction'),1)
  pass('T-08 reviewer scope, private list projection, three/four steps, empty rejection and one deduction each')

  const hr = people.hr
  const newUnit = await call(hr,
    "insert into public.business_units(name,pm_employee_id) values ('TEST HR Unit',$1) returning id as value",[people.pm2.id])
  const newJob = await call(hr,
    "insert into public.job_titles(name,requires_am_approval) values ('TEST HR Job',true) returning id as value")
  const newAuth = randomUUID()
  await conn.query("insert into auth.users values ($1,'test-abs-hr-added@example.test')",[newAuth])
  const newWorker = await call(hr,`insert into public.employees (employee_code,full_name,email,role,job_title_id,business_unit_id,assigned_am_id)
    values ('TEST-ABS-HR-ADDED','TEST HR Added','test-abs-hr-added@example.test','staff',$1,$2,$3) returning id as value`,
    [newJob,newUnit,people.am.id])
  await assert.rejects(() => asAuth(conn,hr,c => c.query('update public.employees set auth_user_id=$1 where id=$2',[newAuth,newWorker])),{code:'42501'})
  await conn.query('update public.employees set auth_user_id=$1 where id=$2',[newAuth,newWorker])
  const worker = { id:newWorker, auth:newAuth }
  const chain = () => call(worker,
    "select jsonb_agg(jsonb_build_array(approver_role,assigned_approver_id) order by sequence_order) as value from public.fn_build_approval_chain()")
  assert.deepEqual((await chain()).slice(0,2),[['am',people.am.id],['pm',people.pm2.id]])
  await asAuth(conn,hr,c => c.query('update public.employees set job_title_id=$1 where id=$2',[job,newWorker]))
  assert.deepEqual((await chain())[0],['pm',people.pm2.id])
  await asAuth(conn,hr,c => c.query('update public.business_units set pm_employee_id=$1 where id=$2',[people.pm.id,newUnit]))
  assert.deepEqual((await chain())[0],['pm',people.pm.id])
  await asAuth(conn,hr,c => c.query('update public.business_units set pm_employee_id=$1 where id=$2',[people.pm2.id,newUnit]))
  const holiday = await call(hr,`insert into public.holidays(holiday_date,name,is_joint_leave)
    values ($1::date+2,'TEST HR Holiday',true) returning id as value`,[date])
  await asAuth(conn,hr,c => c.query("update public.holidays set name='TEST HR Updated' where id=$1",[holiday]))
  assert.equal(await call(hr,'delete from public.holidays where id=$1 returning is_joint_leave as value',[holiday]),true)
  await assert.rejects(() => asAuth(conn,worker,c => c.query("insert into public.job_titles(name) values ('TEST DENIED')")),{code:'42501'})
  await asAuth(conn,hr,c => c.query("select public.fn_record_balance($1,$2,'hr_adjustment',2,'TEST SALDO')",[newWorker,year]))
  const manual = randomUUID()
  const record = (id, person, when, duration, note, client) => call(hr,
    'select public.fn_record_manual_leave($1,$2,$3,$3,$4,$5) as value',[id,person,when,duration,note],client)
  await assert.rejects(() => record(manual,newWorker,date,'half_day_afternoon',' '),{code:'22023'})
  if (db.connect) {
    const a = await db.connect()
    const b = await db.connect()
    assert.deepEqual(await Promise.all([a,b].map(client => record(manual,newWorker,date,'half_day_afternoon','TEST manual',client))),[manual,manual])
  } else {
    assert.equal(await record(manual,newWorker,date,'half_day_afternoon','TEST manual'),manual)
    assert.equal(await record(manual,newWorker,date,'half_day_afternoon','TEST manual'),manual)
  }
  assert.equal(await countEntry(manual,'leave_deduction'),1)
  assert.equal(await scalar(conn,'select source as value from public.leave_requests where id=$1',[manual]),'hr_manual')
  assert.equal(await scalar(conn,"select count(*)::int as value from public.audit_logs where action='hr_manual_leave' and target_id=$1",[manual]),1)
  const huge = randomUUID()
  await assert.rejects(() => call(hr,
    "select public.fn_record_manual_leave($1,$2,$3::date,$3::date+14,'full_day','TEST shortage') as value",[huge,newWorker,date]),{code:'23514'})
  assert.equal(await scalar(conn,'select count(*)::int as value from public.leave_requests where id=$1',[huge]),0)
  assert.equal(await cancel(worker,manual,'TEST cancel'),'cancel_requested')
  assert.ok(includes(await queue(hr,null,true),manual))
  await assert.rejects(() => queue(people.gm,null,true),{code:'42501'})
  const cancellation = (approve, client) => call(hr,'select public.fn_decide_leave_cancellation($1,$2) as value',[manual,approve],client)
  assert.equal(await cancellation(false),'approved')
  await cancel(worker,manual,'TEST cancel retry')
  if (db.connect) {
    const a = await db.connect()
    const b = await db.connect()
    const results = await Promise.allSettled([a,b].map(client => cancellation(true,client)))
    assert.equal(results.filter(result => result.status === 'fulfilled' && result.value === 'cancelled').length,1)
    assert.equal(results.find(result => result.status === 'rejected').reason.code,'22023')
  } else {
    assert.equal(await cancellation(true),'cancelled')
    await assert.rejects(() => cancellation(true),{code:'22023'})
  }
  assert.equal(await countEntry(manual,'cancel_refund'),1)
  assert.equal(Number(await scalar(conn,'select absenta_private.balance($1,$2) as value',[newWorker,year])),2)
  assert.equal(await scalar(conn,"select count(*)::int as value from public.audit_logs where target_id=$1 and action='routing_configuration'",[newWorker]),1)
  pass('T-09 master and routing audit, HR manual idempotency and rollback, adjustment, cancellation approve/reject with one refund')

  const localDay = await scalar(conn,'select absenta_private.local_day()::text as value')
  const leaveDay = await scalar(conn,`select min(d)::date::text as value from generate_series(
    date_trunc('week',absenta_private.local_day())::date,absenta_private.local_day(),interval '1 day'
  ) d where extract(isodow from d) <= 5`)
  for (const leaveYear of new Set([localDay,leaveDay].map(value => Number(value.slice(0,4))))) {
    if (leaveYear === year) continue
    for (const person of [people.pm,people.am]) await asAuth(conn,hr,c =>
      c.query("select public.fn_record_balance($1,$2,'annual_quota',12,'TEST current-year quota')",[person.id,leaveYear]))
  }
  for (const person of [people.pm,people.am]) await call(hr,
    "select public.fn_record_manual_leave($1,$2,$3,$4,'full_day','TEST approver leave') as value",
    [randomUUID(),person.id,leaveDay,localDay])
  const delegatedRequest = await submit(people.staff,'half_day_morning')
  const delegatedApproval = await approval(delegatedRequest,'pm')
  const delegation = await call(people.pm,'select public.fn_set_delegation($1,$2,$3,$4) as value',[people.pm2.id,localDay,date,'TEST delegate'])
  const workspace = await call(people.pm,'select public.fn_delegation_workspace() as value')
  assert.ok(workspace.delegations.some(row => row.id === delegation && row.active_now))
  const forDelegate = (await queue(people.pm2,delegatedRequest))[0].approvals[0]
  assert.ok(forDelegate.delegated && forDelegate.can_decide)
  assert.ok(!(await queue(hr,delegatedRequest))[0].approvals[0].can_override)
  await assert.rejects(() => call(hr,"select public.fn_decide_leave($1,'approved','TEST blocked',true) as value",[delegatedApproval]),{code:'42501'})
  await decide(conn,people.pm2,delegatedApproval)
  const acted = (await queue(hr,delegatedRequest))[0].approvals[0]
  assert.equal(acted.action_type,'delegated')
  assert.equal(acted.acted_name,'TEST-ABS-PM2')
  assert.equal(acted.assigned_name,'TEST-ABS-PM')
  const canReadDelegatedRequest = () => call(people.pm2,'select count(*)::int as value from public.leave_requests where id=$1',[delegatedRequest])
  assert.equal(await canReadDelegatedRequest(),1)
  await asAuth(conn,hr,c => c.query("update public.employees set role='staff' where id=$1",[people.pm2.id]))
  assert.equal(await canReadDelegatedRequest(),0)
  await asAuth(conn,hr,c => c.query("update public.employees set role='pm' where id=$1",[people.pm2.id]))
  assert.equal(await call(people.pm,"update public.approver_delegations set is_active=false where id=$1 returning is_active as value",[delegation]),false)
  const emergency = await submit(people.admin,'half_day_morning')
  for (const [role, actor] of [['pm',hr],['am',people.gm]]) {
    const step = (await queue(actor,emergency))[0].approvals.find(item => item.role === role)
    assert.ok(step.on_leave && step.can_override)
    const override = note => call(actor,"select public.fn_decide_leave($1,'approved',$2,true) as value",[step.id,note])
    await assert.rejects(() => override('\n '),{code:'22023'})
    assert.equal(await override('TEST emergency'), 'pending')
    assert.equal(await scalar(conn,"select count(*)::int as value from public.audit_logs where target_id=$1 and action=$2 and details->>'reason'='TEST emergency'",
      [step.id,actor.role + '_override']),1)
  }
  await approve(emergency,['hr','gm'])
  await assert.rejects(() => conn.query("delete from public.audit_logs where action='hr_override'"),{code:'42501'})
  const summary = await call(people.gm,'select public.fn_gm_leave_summary() as value')
  assert.ok(summary.on_leave_today >= 2)
  await assert.rejects(() => call(hr,'select public.fn_gm_leave_summary() as value'),{code:'42501'})
  pass('T-10 PM delegation, names, end delegation and emergency HR/GM overrides with append-only audit')

  const report = (actor, selectedUnit, status) => call(actor,'select public.fn_hr_leave_report($1,$1,$2,$3) as value',[date,selectedUnit,status])
  assert.deepEqual(await report(hr,newUnit,'approved'),{rows:[],count:0,days:0})
  const filtered = await report(hr,newUnit,'cancelled')
  assert.equal(filtered.count,1)
  assert.equal(filtered.days,0.5)
  assert.equal(filtered.rows[0].status,'cancelled')
  assert.equal(filtered.rows[0].employee_name,'TEST HR Added')
  const all = await report(hr,null,null)
  assert.equal(all.count,all.rows.length)
  assert.equal(all.days,all.rows.reduce((total,row) => total + row.working_days,0))
  assert.ok(all.rows.every(row => !Object.hasOwn(row,'reason') && row.start_date === date))
  await assert.rejects(() => report(people.gm,null,null),{code:'42501'})
  await assert.rejects(() => report(hr,null,'invalid'),{code:'22023'})
  pass('T-11 period, unit and status filters, matching totals, HR-only access and privacy')
}
