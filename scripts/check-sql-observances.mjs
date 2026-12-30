import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function checkObservances({ conn, asAuth, scalar, people, pass }) {
  // Isolate the report month and its quota from the other SQL fixtures.
  const { day, year, month, national, joint } = await scalar(conn, `
    select jsonb_build_object('day',d,'year',extract(year from d),'month',extract(month from d),
      'national',d+1,'joint',d+2) as value
    from (select (date_trunc('week',date_trunc('year',now() at time zone 'Asia/Jakarta')
      + interval '5 years 4 months') + interval '7 days')::date d) fixture`)
  const rpc = (person, sql, args) => asAuth(conn, person, client => scalar(client, sql, args))
  const add = (person, date, name, jointLeave, observance) => asAuth(conn, person, client => client.query(
    'insert into public.holidays(holiday_date,name,is_joint_leave,is_observance) values ($1,$2,$3,$4)',
    [date, 'TEST-ABS-' + name, jointLeave, observance]))
  await assert.rejects(() => add(people.staff, day, 'OBSERVANCE', false, true), { code: '42501' })
  await assert.rejects(() => add(people.hr, day, 'INVALID', true, true), { code: '23514' })
  const revision = () => scalar(conn, 'select revision::int as value from public.leave_calendar_revision')
  const before = await revision()
  await add(people.hr, day, 'OBSERVANCE', false, true)
  assert.equal(await revision(), before + 1)
  await add(people.hr, national, 'NATIONAL', false, false)
  await add(people.admin, joint, 'JOINT', true, false)

  const entries = [
    { date: day, name: 'TEST-ABS-OBSERVANCE', joint: false, is_observance: true },
    { date: national, name: 'TEST-ABS-NATIONAL', joint: false, is_observance: false },
    { date: joint, name: 'TEST-ABS-JOINT', joint: true, is_observance: false },
  ]
  for (const name of ['fn_leave_calendar', 'fn_mcp_calendar']) {
    const calendar = await rpc(people.staff, 'select public.' + name + '($1,$2) as value', [day,joint])
    assert.deepEqual(calendar.holidays, entries)
  }

  const preview = (person, date, duration = 'full_day') => rpc(person,
    'select public.fn_preview_leave($1,$1,$2) as value', [date,duration])
  for (const date of [national, joint]) {
    await assert.rejects(() => preview(people.staff,date), { code: '22023' })
  }
  await rpc(people.hr, "select public.fn_record_balance($1,$2,'annual_quota',12,'TEST-ABS-T15-QUOTA') as value",
    [people.staff.id,year])
  assert.deepEqual((await preview(people.staff,day)).years, [{ year, days: 1, available: 12 }])
  assert.equal((await preview(people.staff,day,'half_day_morning')).years[0].days, 0.5)
  const id = await rpc(people.staff,
    "select public.fn_submit_leave($1::date,$1::date,'full_day','TEST-ABS-T15-LEAVE') as value", [day])
  assert.equal(await scalar(conn,'select working_days::float8 as value from public.leave_requests where id=$1',[id]),1)
  assert.ok((await preview(people.hr,day)).conflicts.length > 0)
  const summary = await rpc(people.hr, 'select public.fn_mcp_monthly_summary($1,$2) as value', [year,month])
  assert.deepEqual(summary, [{ business_unit: 'TEST-Unit Absenta', status: 'pending', requests: 1, working_days: 1 }])
  pass('T-15 observance category and revision, calendar/MCP projection, HR/Superadmin RLS, full/half-day preview, submission, conflict and monthly summary')
}
