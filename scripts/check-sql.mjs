import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import { checkApprovals } from './check-sql-approvals.mjs'
import { checkNotifications } from './check-sql-notifications.mjs'
import { checkObservances } from './check-sql-observances.mjs'
import { checkMcp } from './check-sql-mcp.mjs'
import { checkSuperAdmin } from './check-sql-super-admin.mjs'

const pgBin = process.env.ABSENTA_PG_BIN
const asAuth = async (client, user, callback) => {
  await client.query("select set_config('request.jwt.claim.sub',$1,false)", [user.auth])
  await client.query('set role authenticated')
  try { return await callback(client) } finally { await client.query('reset role') }
}
const scalar = async (client, sql, args) => (await client.query(sql, args)).rows[0].value
const days = amount => Number(amount)
const people = Object.fromEntries([
  ['staff','staff'], ['admin','staff'], ['am','am'], ['pm','pm'], ['hr','hr'], ['gm','gm'], ['pm2','pm'],
].map(([name, role], index) => [name, {
  name, role, id: '10000000-0000-4000-8000-00000000000' + (index + 1),
  auth: '20000000-0000-4000-8000-00000000000' + (index + 1),
}]))
const unit = '30000000-0000-4000-8000-000000000001'
const job = '40000000-0000-4000-8000-000000000001'
const adminJob = '40000000-0000-4000-8000-000000000002'
const checks = []
const pass = name => { checks.push(name); console.log('PASS ' + name) }
const readSql = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const tables = [
  'app_settings','leave_calendar_revision',
  'public_otp_codes','device_tokens','notifications','audit_logs','leave_balance_ledger',
  'leave_approvals','leave_requests','approver_delegations','holidays','employees','business_units','job_titles',
]

async function startDatabase() {
  if (!pgBin) {
    const primary = new PGlite()
    return { primary, exec: sql => primary.exec(sql), stop: () => primary.close() }
  }
  const port = await new Promise((resolve, reject) => {
    const listener = createServer().on('error', reject).listen(0, '127.0.0.1', () => {
      const { port: allocatedPort } = listener.address()
      listener.close(error => error ? reject(error) : resolve(allocatedPort))
    })
  })
  const cluster = mkdtempSync(path.resolve('.qa/pg-'))
  assert.equal(path.dirname(cluster), path.resolve('.qa'))
  const data = path.join(cluster, 'data')
  const passwordFile = path.join(cluster, 'password')
  const password = randomBytes(36).toString('hex')
  const tool = name => path.join(pgBin, process.platform === 'win32' ? name + '.exe' : name)
  const ctl = args => execFileSync(tool('pg_ctl'), ['-D', data, '-w', ...args], { timeout: 30000, stdio: 'ignore', windowsHide: true })
  const clients = []
  let started = false
  const stop = async () => {
    await Promise.allSettled(clients.map(client => client.end()))
    if (started) ctl(['stop', '-m', 'fast'])
    rmSync(cluster, { recursive: true, force: true })
  }
  const connect = async () => {
    const client = new pg.Client({ host: '127.0.0.1', port, database: 'postgres', user: 'absenta_test', password })
    clients.push(client)
    await client.connect()
    return client
  }
  try {
    writeFileSync(passwordFile, password + '\n', { mode: 0o600 })
    execFileSync(tool('initdb'), ['-D', data, '-U', 'absenta_test', '--auth=scram-sha-256',
      '--pwfile=' + passwordFile, '--encoding=UTF8', '--locale=C'], { timeout: 90000 })
    rmSync(passwordFile)
    ctl(['start','-l',path.join(cluster,'server.log'),'-o','-h 127.0.0.1 -p ' + port + ' -c wal_level=logical'])
    started = true
    const primary = await connect()
    return { primary, exec: sql => primary.query(sql), connect, stop }
  } catch (error) {
    await stop()
    throw error
  }
}

const db = await startDatabase()
const { primary: conn, exec } = db
let seeded = false
try {
  await exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text not null, email_confirmed_at timestamptz default now());
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb, '{}') $$;
    grant usage on schema auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    alter default privileges grant all on tables to anon,authenticated,service_role;
    alter default privileges grant execute on functions to anon,authenticated,service_role;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean not null, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      bucket_id text not null references storage.buckets(id), name text not null, primary key (bucket_id,name)
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated,service_role;
  `)
  console.log('ENGINE ' + await scalar(conn, 'select version() as value'))
  await exec(readSql('../supabase/migrations/0001_absenta_core.sql'))
  await exec(readSql('../supabase/migrations/0002_absenta_accounts.sql'))
  if (pgBin) await exec('create publication supabase_realtime for table public.leave_requests')
  await exec(readSql('../supabase/migrations/0003_absenta_leave_calendar.sql'))
  await exec(readSql('../supabase/migrations/0004_absenta_approvals_hr.sql'))
  await exec(readSql('../supabase/migrations/0005_absenta_notifications_push.sql'))
  await exec(readSql('../supabase/migrations/0006_absenta_super_admin.sql'))
  await exec(readSql('../supabase/migrations/0007_absenta_mcp.sql'))
  await exec(readSql('../supabase/migrations/0008_absenta_observances.sql'))
  await exec(readSql('../supabase/seed.sql'))
  await exec(readSql('../supabase/seed.sql'))
  assert.equal(await scalar(conn, "select count(*)::int as value from pg_tables where schemaname='public' and rowsecurity"), 14)
  assert.equal(await scalar(conn, "select approval_mode || '/' || require_otp_public_balance::text || '/' || default_annual_quota as value from public.app_settings"), 'parallel/true/12.0')
  pass('Eight migrations, 14 RLS tables, seed idempotence')
  if (pgBin) {
    const publication = await conn.query("select tablename from pg_publication_tables where pubname='supabase_realtime' order by 1")
    assert.deepEqual(publication.rows, [{ tablename: 'leave_calendar_revision' }, { tablename: 'notifications' }])
    pass('T-07/T-12 native publication exposes calendar revision and notifications')
  }

  // Relative date fixtures stay on a Monday, comfortably after the local business date.
  const date = await scalar(conn, "select (date_trunc('week', (now() at time zone 'Asia/Jakarta') + interval '28 days')::date)::text as value")
  const year = Number(date.slice(0,4))
  await conn.query('insert into public.business_units(id,name) values ($1,$2)', [unit, 'TEST-Unit Absenta'])
  seeded = true
  await conn.query('insert into public.job_titles(id,name,requires_am_approval) values ($1,$2,false),($3,$4,true)',
    [job, 'TEST-ABS-JOB', adminJob, 'TEST-ABS-ADMIN-JOB'])
  for (const p of Object.values(people)) {
    const email = 'test-abs-' + p.name + '@example.test'
    await conn.query('insert into auth.users values ($1,$2)', [p.auth, email])
    await conn.query(`insert into public.employees(id,auth_user_id,employee_code,full_name,email,role,job_title_id,business_unit_id)
      values ($1,$2,$3,$3,$4,$5,$6,$7)`, [p.id,p.auth,'TEST-ABS-' + p.name.toUpperCase(),email,p.role,p.name === 'admin' ? adminJob : job,unit])
  }
  await conn.query('update public.business_units set pm_employee_id=$1 where id=$2', [people.pm.id, unit])
  await conn.query('update public.employees set assigned_am_id=$1 where id=$2', [people.am.id, people.admin.id])
  await conn.query("insert into public.holidays(holiday_date,name) values ($1::date + 1,'TEST-ABS-HOLIDAY')", [date])
  await conn.query("insert into public.device_tokens(employee_id,platform,device_name) values ($1,'windows','TEST-ABS-DEVICE')", [people.admin.id])
  for (const p of Object.values(people)) {
    await asAuth(conn, people.hr, c => c.query("select public.fn_record_balance($1,$2,'annual_quota',12,'TEST-ABS-QUOTA')", [p.id,year]))
  }

  const expected = { staff:'pm,hr,gm', admin:'am,pm,hr,gm', am:'pm,hr,gm', pm:'hr,gm', hr:'', gm:'' }
  for (const [name, chain] of Object.entries(expected)) {
    assert.equal(await asAuth(conn, people[name], c => scalar(c,
      "select coalesce(string_agg(approver_role,',' order by sequence_order),'') as value from public.fn_build_approval_chain()")), chain)
  }
  pass('Six SQL approval chains')

  const calc = (first, last, duration) => asAuth(conn, people.staff, c => scalar(c,
    'select public.fn_calculate_working_days($1::date+$2::int,$1::date+$3::int,$4) as value', [date,first,last,duration])).then(days)
  assert.equal(await calc(-3,2,'full_day'), 3)
  assert.equal(await calc(0,0,'half_day_morning'), 0.5)
  assert.equal(await calc(0,0,'half_day_afternoon'), 0.5)
  for (const [first,last] of [[0,1],[1,1],[-1,-1]]) await assert.rejects(() => calc(first,last,'half_day_morning'), { code:'22023' })
  pass('SQL weekdays, holidays, half-day and invalid dates')

  const submit = (p,duration) => asAuth(conn,p,c => scalar(c,
    "select public.fn_submit_leave($1,$1,$2,'TEST-ABS-REQUEST') as value",[date,duration]))
  const request = await submit(people.staff,'half_day_morning')
  assert.equal(await scalar(conn,
    "select (attachment_path is null and status='pending' and approval_mode='parallel') as value from public.leave_requests where id=$1",[request]),true)
  assert.equal(days(await scalar(conn, "select absenta_private.balance($1,$2)-absenta_private.reserved($1,$2) as value",[people.staff.id,year])),11.5)
  pass('INV-2 pending reservation and no attachment')

  const approval = (id, role) => scalar(conn, 'select id as value from public.leave_approvals where leave_request_id=$1 and approver_role=$2',[id,role])
  const decide = (client, p, id, decision = 'approved', note = null) => asAuth(client,p,c => scalar(c,
    'select public.fn_decide_leave($1,$2,$3) as value',[id,decision,note]))
  const pmStep = await approval(request,'pm')
  const hrStep = await approval(request,'hr')
  const gmStep = await approval(request,'gm')
  await assert.rejects(() => decide(conn,people.admin,pmStep),{code:'42501'})
  await assert.rejects(() => decide(conn,people.gm,gmStep,'rejected'),{code:'22023'})
  assert.equal(await decide(conn,people.gm,gmStep),'pending')
  assert.equal(await decide(conn,people.pm,pmStep),'pending')
  if (db.connect) {
    const first = await db.connect()
    const second = await db.connect()
    const decisions = await Promise.all([decide(first,people.hr,hrStep),decide(second,people.hr,hrStep)])
    assert.deepEqual(decisions,['approved','approved'])
    pass('INV-4 concurrent final approval on two PostgreSQL connections')
  } else {
    assert.equal(await decide(conn,people.hr,hrStep),'approved')
    assert.equal(await decide(conn,people.hr,hrStep),'approved')
    pass('Repeated final approval in PGlite')
  }
  assert.equal(await scalar(conn, "select count(*)::int as value from public.leave_balance_ledger where reference_request_id=$1 and entry_type='leave_deduction' and delta_days=-0.5",[request]),1)
  assert.equal(days(await scalar(conn, "select absenta_private.balance($1,$2) as value",[people.staff.id,year])),11.5)
  pass('INV-3 exactly one ledger deduction')

  await conn.query('set role anon')
  try {
    for (const table of ['employees','leave_balance_ledger','v_calendar_events','public_otp_codes']) {
      await assert.rejects(() => conn.query('select * from public.' + table),{code:'42501'})
    }
    await assert.rejects(() => conn.query('select public.fn_build_approval_chain()'),{code:'42501'})
  } finally { await conn.query('reset role') }
  await asAuth(conn,people.admin,async c => {
    assert.equal(await scalar(c,'select count(*)::int as value from public.leave_requests where id=$1',[request]),0)
    assert.equal(await scalar(c,'select count(*)::int as value from public.employees'),1)
    assert.equal(await scalar(c,'select count(*)::int as value from public.v_calendar_events where leave_request_id=$1',[request]),1)
    const calendar = await c.query('select * from public.v_calendar_events limit 1')
    assert.deepEqual(Object.keys(calendar.rows[0]),['leave_request_id','employee_name','business_unit_name','is_admin_group','start_date','end_date','duration_type','working_days','status'])
    await assert.rejects(() => c.query("update public.leave_requests set status='approved'"),{code:'42501'})
    await assert.rejects(() => c.query('select * from public.public_otp_codes'),{code:'42501'})
  })
  pass('INV-6 anon blocked, staff scoped, calendar projection safe')

  assert.equal(await asAuth(conn,people.staff,c => scalar(c,
    "select public.fn_request_leave_cancellation($1,'TEST-ABS-CANCEL') as value",[request])),'cancel_requested')
  assert.equal(await asAuth(conn,people.hr,c => scalar(c,
    'select public.fn_decide_leave_cancellation($1,true) as value',[request])),'cancelled')
  assert.equal(days(await scalar(conn, "select absenta_private.balance($1,$2) as value",[people.staff.id,year])),12)
  assert.equal(await scalar(conn, "select count(*)::int as value from public.leave_balance_ledger where reference_request_id=$1 and entry_type='cancel_refund' and delta_days=0.5",[request]),1)
  pass('INV-5 cancellation refunds exact amount')

  for (const person of [people.hr,people.gm]) {
    const id = await submit(person,'half_day_afternoon')
    assert.equal(await scalar(conn, "select (status='approved') as value from public.leave_requests where id=$1",[id]),true)
    assert.equal(await scalar(conn, 'select count(*)::int as value from public.leave_approvals where leave_request_id=$1',[id]),0)
    assert.equal(await scalar(conn, "select count(*)::int as value from public.leave_balance_ledger where reference_request_id=$1 and delta_days=-0.5",[id]),1)
    assert.equal(await scalar(conn, "select count(*)::int as value from public.notifications where reference_request_id=$1 and type='info_notice'",[id]),1)
  }
  pass('HR and GM formalities approve, deduct and notify')

  const calendar = (user, scope = 'all') => asAuth(conn, user, c => scalar(c,
    'select public.fn_leave_calendar($1::date-3,$1::date+5,$2) as value', [date, scope]))
  const preview = (user, from, to, duration = 'full_day', id = null) => asAuth(conn, user, c => scalar(c,
    'select public.fn_preview_leave($1,$2,$3,$4) as value', [from, to, duration, id]))
  const revision = () => scalar(conn, 'select revision::int as value from public.leave_calendar_revision')
  const revisionBefore = await revision()
  if (pgBin) await conn.query("select pg_create_logical_replication_slot('absenta_phase2_test','pgoutput')")
  const upload = people.staff.id + '/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf'
  const insertUpload = (person, path) => asAuth(conn, person, c => c.query(
    "insert into storage.objects(bucket_id,name) values ('leave-attachments',$1)", [path]))
  const otherUnit = '30000000-0000-4000-8000-000000000002'
  await conn.query('insert into public.business_units(id,name) values ($1,$2)', [otherUnit, 'TEST-Other-Unit'])
  await conn.query('update public.employees set business_unit_id=$1 where id=$2', [otherUnit, people.gm.id])
  const tally = user => asAuth(conn, user, c => scalar(c, 'select public.fn_leave_balance($1) as value', [year]))
  const bucket = await conn.query("select public,file_size_limit::int,allowed_mime_types from storage.buckets where id='leave-attachments'")
  assert.deepEqual(bucket.rows, [{ public: false, file_size_limit: 5242880, allowed_mime_types: ['application/pdf','image/jpeg','image/png'] }])
  await assert.rejects(() => insertUpload(people.admin, upload), { code: '42501' })
  await assert.rejects(() => insertUpload(people.staff, upload.replace('.pdf', '.html')), { code: '42501' })
  await insertUpload(people.staff, upload)
  const submitRange = (from, to, duration, reason, path = null) => asAuth(conn, people.staff, c => scalar(c,
    'select public.fn_submit_leave($1,$2,$3,$4,$5) as value', [from,to,duration,reason,path]))
  const dates = await conn.query("select ($1::date-3)::text as friday, ($1::date+2)::text as wednesday, ($1::date+1)::text as holiday", [date])
  const { friday, wednesday, holiday } = dates.rows[0]
  await assert.rejects(() => submitRange(date,date,'full_day','TEST Missing object', upload.replace('aaaa','bbbb')), { code: '22023' })
  await assert.rejects(() => submitRange(wednesday,friday,'full_day','Invalid range'), { code: '22023' })
  await assert.rejects(() => submitRange(holiday,holiday,'half_day_morning','Holiday'), { code: '22023' })
  await assert.rejects(() => submitRange(date,date,'full_day',' '), { code: '22023' })
  await assert.rejects(() => submitRange('2000-01-01','2000-01-01','full_day','Past date'), { code: '22023' })
  const three = await submitRange(friday,wednesday,'full_day','TEST confidential reason',upload)
  assert.deepEqual(await tally(people.staff), { quota:12,used:0,pending:3,available:9 })
  assert.equal(await scalar(conn,'select working_days::float as value from public.leave_requests where id=$1',[three]),3)
  const previewOther = await preview(people.admin,date,date)
  assert.ok(previewOther.conflicts.includes('TEST-ABS-STAFF'))
  assert.ok(!previewOther.conflicts.includes('TEST-ABS-GM'))
  assert.equal((await preview(people.staff,date,date,'half_day_morning')).years[0].days,0.5)
  assert.ok((await revision()) > revisionBefore)
  const otherCalendar = await calendar(people.admin,'unit')
  assert.equal(otherCalendar.holidays[0].date,holiday)
  assert.ok(otherCalendar.leaves.some(row => row.name === 'TEST-ABS-STAFF' && row.status === 'pending'))
  assert.ok(!otherCalendar.leaves.some(row => row.name === 'TEST-ABS-GM'))
  assert.ok((await calendar(people.admin)).leaves.some(row => row.name === 'TEST-ABS-GM'))
  assert.deepEqual((await calendar(people.admin,'mine')).leaves, [])
  assert.deepEqual(Object.keys(otherCalendar.leaves[0]).sort(), ['duration','end','mine','name','start','status','unit'])
  assert.equal(await asAuth(conn, people.admin, c => scalar(c,'select count(*)::int as value from storage.objects')),0)
  assert.equal(await asAuth(conn, people.pm, c => scalar(c,'select count(*)::int as value from storage.objects')),1)
  await asAuth(conn, people.staff, c => c.query('delete from storage.objects where name=$1',[upload]))
  assert.equal(await scalar(conn,'select count(*)::int as value from storage.objects'),1)
  await conn.query('set role anon')
  try {
    await assert.rejects(() => conn.query("select public.fn_leave_calendar('2026-01-01','2026-01-31','all')"), { code:'42501' })
    await assert.rejects(() => conn.query('select * from public.leave_calendar_revision'), { code:'42501' })
    assert.equal(await scalar(conn,'select count(*)::int as value from storage.objects'),0)
  } finally { await conn.query('reset role') }
  pass('T-04/T-07: three working days, half-day, private attachment, conflict and scope, safe calendar columns')

  const revisionEdit = await revision()
  const stepBeforeEdit = await approval(three,'pm')
  assert.equal(await decide(conn,people.pm,stepBeforeEdit),'pending')
  const update = (person,id,first,last,duration,reason,path = upload) => asAuth(conn, person, c => scalar(c,
    'select public.fn_update_leave($1,$2,$3,$4,$5,$6) as value', [id,first,last,duration,reason,path]))
  const cancel = (person,id,reason = null) => asAuth(conn, person, c => scalar(c,
    'select public.fn_request_leave_cancellation($1,$2) as value', [id,reason]))
  await assert.rejects(() => update(people.admin,three,date,date,'full_day','Not mine'), { code:'42501' })
  await assert.rejects(() => update(people.staff,three,date,wednesday,'half_day_afternoon','Wrong duration'), { code:'22023' })
  await assert.rejects(() => update(people.staff,three,date,date,'full_day','  '), { code:'22023' })
  assert.deepEqual((await preview(people.staff,date,date,'half_day_afternoon',three)).years,[{ year,days:0.5,available:12 }])
  assert.equal(await update(people.staff,three,date,date,'half_day_afternoon','TEST changed draft',null),three)
  assert.notEqual(await approval(three,'pm'),stepBeforeEdit)
  await assert.rejects(() => decide(conn,people.pm,stepBeforeEdit), { code:'P0002' })
  await assert.rejects(() => asAuth(conn,people.staff,c => c.query(
    "select public.fn_update_leave($1,$2,$2,'full_day','Stale edit',null,'2000-01-01T00:00:00Z')", [three,date])),
  { code:'22023' })
  assert.equal(await scalar(conn,"select count(*)::int as value from public.leave_approvals where leave_request_id=$1 and status='pending'",[three]),3)
  assert.deepEqual(await tally(people.staff),{ quota:12,used:0,pending:0.5,available:11.5 })
  assert.ok((await revision()) > revisionEdit)
  assert.equal(await cancel(people.staff,three),'cancelled')
  await assert.rejects(() => update(people.staff,three,date,date,'full_day','Closed'), { code:'22023' })
  assert.ok(!(await calendar(people.admin)).leaves.some(row => row.name === 'TEST-ABS-STAFF'))
  assert.deepEqual(await tally(people.staff),{ quota:12,used:0,pending:0,available:12 })
  await asAuth(conn, people.staff, c => c.query('delete from storage.objects where name=$1',[upload]))
  assert.equal(await scalar(conn,'select count(*)::int as value from storage.objects'),0)
  pass('T-05: owner-only update, approval reset, stale decision rejected, cancellation releases pending')
  if (pgBin) {
    const stream = await conn.query(`select data from pg_logical_slot_get_binary_changes(
      'absenta_phase2_test',null,null,'proto_version','1','publication_names','supabase_realtime')`)
    const frames = stream.rows.map(row => row.data)
    const relations = frames.filter(frame => frame[0] === 82)
    assert.ok(relations.length > 0)
    assert.ok(relations.every(frame => ['leave_calendar_revision', 'notifications'].some(table => frame.includes(Buffer.from(table)))))
    assert.ok(relations.some(frame => frame.includes(Buffer.from('notifications'))))
    assert.ok(frames.some(frame => frame[0] === 73 && frame.includes(Buffer.from('approval_needed'))))
    assert.ok(frames.filter(frame => frame[0] === 85).length >= 3)
    for (const value of ['reason','attachment_path','TEST confidential reason',upload]) {
      assert.ok(frames.every(frame => !frame.includes(Buffer.from(value))))
    }
    await conn.query("select pg_drop_replication_slot('absenta_phase2_test')")
    pass('T-07 native pgoutput: submit, edit and cancel emit revision increments without private columns')
  }

  for (const [delta, description] of [[1,'TEST add quota'],[-0.5,'TEST correct quota']]) {
    await asAuth(conn,people.hr,c => c.query("select public.fn_record_balance($1,$2,'hr_adjustment',$3,$4)",
      [people.staff.id,year,delta,description]))
  }
  assert.deepEqual(await tally(people.staff),{ quota:12,used:0,pending:0,available:12.5 })
  assert.equal(await scalar(conn,"select count(*)::int as value from public.leave_balance_ledger where entry_type='hr_adjustment' and description like 'TEST %'"),2)
  const boundary = await conn.query(`select
    (select max(d)::date::text from generate_series(make_date($1::int+1,12,25),make_date($1::int+1,12,31),interval '1 day') d where extract(isodow from d)<=5) as december,
    (select min(d)::date::text from generate_series(make_date($1::int+2,1,1),make_date($1::int+2,1,7),interval '1 day') d where extract(isodow from d)<=5) as january`,[year])
  const { december, january } = boundary.rows[0]
  await assert.rejects(() => submitRange(december,january,'full_day','TEST Cross-year shortage'),{ code:'23514' })
  for (const fundedYear of [year+1,year+2]) {
    await asAuth(conn,people.hr,c => c.query("select public.fn_record_balance($1,$2,'annual_quota',1,'TEST cross-year quota')",[people.staff.id,fundedYear]))
  }
  const cross = await submitRange(december,january,'full_day','TEST Cross-year')
  assert.deepEqual(await scalar(conn,'select working_days_by_year as value from public.leave_requests where id=$1',[cross]),
    { [year+1]:1,[year+2]:1 })
  await assert.rejects(() => update(people.staff,cross,date,december,'full_day','TEST insufficient',null),{ code:'23514' })
  await cancel(people.staff,cross)
  pass('T-06: INV-2 reservation, HR adjustments +1 and -0.5, cross-year balance and shortage')

  await asAuth(conn,people.hr,c => c.query("update public.app_settings set approval_mode='sequential'"))
  const sequential = await submit(people.admin,'full_day')
  const amSequential = await approval(sequential,'am')
  const pmSequential = await approval(sequential,'pm')
  const hrSequential = await approval(sequential,'hr')
  await assert.rejects(() => decide(conn,people.pm,pmSequential),{code:'22023'})
  assert.equal(await decide(conn,people.am,amSequential),'pending')
  await asAuth(conn,people.pm,c => c.query("select public.fn_set_delegation($1,(now() at time zone 'Asia/Jakarta')::date,$2,'TEST-ABS-DELEGATION')",[people.pm2.id,date]))
  assert.equal(await decide(conn,people.pm2,pmSequential),'pending')
  assert.equal(await scalar(conn,"select action_type as value from public.leave_approvals where id=$1",[pmSequential]),'delegated')
  assert.equal(await decide(conn,people.hr,hrSequential,'rejected','TEST-ABS-REJECTION'),'rejected')
  assert.equal(await scalar(conn,'select count(*)::int as value from public.leave_balance_ledger where reference_request_id=$1',[sequential]),0)
  pass('Sequential order, delegation, rejection and no deduction')

  await asAuth(conn,people.pm,c => c.query('update public.approver_delegations set is_active=false'))
  await asAuth(conn,people.hr,c => c.query("update public.app_settings set approval_mode='parallel'"))
  await checkApprovals({ conn, db, asAuth, scalar, people, year, date, job, submit, decide, approval, cancel, pass })
  await checkSuperAdmin({ conn, asAuth, scalar, people, year, date, unit, job, submit, decide, approval, cancel, pass })

  await conn.query('update public.employees set is_super_admin=true where id=$1', [people.admin.id])
  try {
    await checkMcp({ conn, asAuth, scalar, people, date, decide, approval, pass })
    await checkObservances({ conn, asAuth, scalar, people, pass })
  } finally {
    await conn.query('update public.employees set is_super_admin=false where id=$1', [people.admin.id])
  }

  assert.equal(await scalar(conn,`select bool_and(absenta_private.balance(total.employee_id,total.year)=total.delta) as value from
    (select employee_id,year,sum(delta_days) as delta from public.leave_balance_ledger group by 1,2) total`),true)
  await assert.rejects(() => conn.query('update public.leave_balance_ledger set balance_after=0'),{code:'42501'})
  pass('INV-1 ledger equals sum and is append-only')

  await asAuth(conn,people.hr,c => c.query('update public.employees set is_active=false where id=$1',[people.admin.id]))
  assert.equal(await scalar(conn,'select is_revoked as value from public.device_tokens where employee_id=$1',[people.admin.id]),true)
  assert.equal(await asAuth(conn,people.admin,c => scalar(c,'select count(*)::int as value from public.v_calendar_events')),0)
  await assert.rejects(() => submit(people.admin,'full_day'),{code:'42501'})
  await assert.rejects(() => asAuth(conn,people.admin,c => c.query(
    'select public.fn_calculate_working_days($1,$1)', [date])),{code:'42501'})
  assert.equal(await scalar(conn,"select count(*)::int as value from public.audit_logs where target_id=$1 and actor_id=$2 and action='routing_configuration'",[people.admin.id,people.hr.id]),1)
  pass('Employee deactivation revokes devices and database access')

  const challenge = '60000000-0000-4000-8000-000000000001'
  const expired = '60000000-0000-4000-8000-000000000002'
  const spent = '60000000-0000-4000-8000-000000000003'
  await assert.rejects(() => asAuth(conn, people.staff, c => c.query(
    'select public.fn_public_balance($1)', [people.staff.id])), { code: '42501' })
  const issue = id => scalar(conn, "select public.fn_issue_public_otp($1,$2,'fixture-hash','balance') as value", [id, people.staff.id])
  const verify = (id, hash) => scalar(conn, "select public.fn_verify_public_otp($1,$2) as value", [id, hash])
  assert.equal(await issue(challenge), true)
  assert.equal(await issue(expired), false)
  assert.equal(await verify(challenge, 'wrong'), null)
  assert.equal(await scalar(conn, 'select attempts as value from public.public_otp_codes where id=$1',[challenge]), 1)
  const balance = await verify(challenge, 'fixture-hash')
  assert.deepEqual(Object.keys(balance).sort(), ['available', 'pending', 'quota', 'used'])
  assert.equal(await verify(challenge, 'fixture-hash'), null)
  await conn.query(`insert into public.public_otp_codes (id,employee_id,code_hash,attempts,created_at,expires_at)
    values ($1,$3,'fixture-hash',0,now()-interval '6 minutes',now()-interval '1 minute'),
    ($2,$3,'fixture-hash',4,now(),now()+interval '5 minutes')`, [expired, spent, people.staff.id])
  assert.equal(await verify(expired, 'fixture-hash'), null)
  assert.equal(await verify(spent, 'wrong'), null)
  assert.equal(await verify(spent, 'fixture-hash'), null)
  pass('Public OTP reuse, expiry, cooldown, attempt limit, service-only balance')

  const session = '70000000-0000-4000-8000-000000000001'
  await conn.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ session_id: session })])
  await conn.query('insert into auth.sessions(id,user_id) values($1,$2)', [session, people.staff.auth])
  const register = person => asAuth(conn, person, c => scalar(c,
    "select public.fn_register_device('windows','TEST-ABS-DEVICE') as value"))
  const device = await register(people.staff)
  assert.equal(await register(people.staff), device)
  const revoke = person => asAuth(conn, person, c => scalar(c, 'select public.fn_revoke_device($1) as value', [device]))
  assert.equal(await revoke(people.pm), false)
  assert.deepEqual(await asAuth(conn, people.staff, c => scalar(c,
    'select public.fn_set_notifications(false,true,false) as value')), { inapp: false, windows: true, android: false })
  assert.equal(await revoke(people.staff), true)
  assert.equal(await scalar(conn, 'select count(*)::int as value from auth.sessions where id=$1', [session]), 0)
  await assert.rejects(() => register(people.staff), { code: '42501' })
  assert.equal(await asAuth(conn, people.staff, c => scalar(c, 'select count(*)::int as value from public.employees')), 0)
  pass('Device registration, ownership, notifications, and revoked-session RLS')
  await checkNotifications({conn, asAuth, scalar, people, pass})
} finally {
  try {
    if (seeded) {
      // The harness owns a fresh isolated database. Suspend history triggers only during its cleanup transaction.
      await exec(`begin;
        alter table public.leave_balance_ledger disable trigger ledger_append_only;
        alter table public.audit_logs disable trigger audit_append_only;
        truncate ${tables.map(table => 'public.' + table).join(',')},auth.sessions,auth.users,storage.objects,storage.buckets;
        alter table public.leave_balance_ledger enable trigger ledger_append_only;
        alter table public.audit_logs enable trigger audit_append_only;
        commit;`)
      for (const table of [...tables.map(table=>'public.'+table),'auth.users','auth.sessions','storage.objects','storage.buckets']) {
        const count = await scalar(conn,'select count(*)::int as value from '+table)
        assert.equal(count,0,table)
        console.log('CLEANUP ' + table + ' = ' + count)
      }
    }
  } finally {
    await db.stop()
  }
}
console.log(checks.length + ' SQL groups passed ' + (pgBin ? 'on native PostgreSQL' : 'on PGlite'))
