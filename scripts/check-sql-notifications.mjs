import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function checkNotifications({ conn, asAuth, scalar, people, pass }) {
  await conn.query("select set_config('request.jwt.claims','{}',false)")
  const own = randomUUID()
  const other = randomUUID()
  const session = randomUUID()
  const row = (id, worker) => conn.query(`insert into public.notifications
    (id,recipient_id,title,body,type) values ($1,$2,'TEST inbox','TEST message','fixture')`, [id,worker.id])
  await row(own, people.staff)
  await row(other, people.pm)
  const staff = (sql, args) => asAuth(conn, people.staff, c => c.query(sql,args))
  assert.deepEqual((await staff('select id from public.notifications where id in ($1,$2)', [own,other])).rows, [{ id: own }])
  await assert.rejects(() => staff('update public.notifications set is_read=true'), { code: '42501' })
  await staff('select public.fn_read_notification($1)', [other])
  assert.equal(await scalar(conn,'select is_read as value from public.notifications where id=$1',[other]), false)
  await staff('select public.fn_read_notification($1)', [own])
  assert.equal(await scalar(conn,'select is_read as value from public.notifications where id=$1',[own]), true)
  await staff('select public.fn_read_all_notifications()')
  assert.equal(await scalar(conn,'select count(*)::int as value from public.notifications where recipient_id=$1 and not is_read',[people.staff.id]),0)
  assert.equal(await scalar(conn,'select is_read as value from public.notifications where id=$1',[other]),false)
  await assert.rejects(() => staff('select public.fn_android_push_targets($1)',[people.staff.id]),{code:'42501'})

  await conn.query('insert into auth.sessions(id,user_id) values ($1,$2)',[session,people.staff.auth])
  await conn.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:session})])
  try {
    const registered = await staff("select public.fn_register_device('android','TEST-ABS-ANDROID') as id")
    const device = registered.rows[0].id
    const targets = async () => (await conn.query('select token from public.fn_android_push_targets($1)',[people.staff.id])).rows
    const register = token => staff('select public.fn_register_android_push($1)',[token])
    await assert.rejects(() => staff('select fcm_token from public.device_tokens'),{code:'42501'})
    await assert.rejects(() => register('bad token'),{code:'22023'})
    await staff('select public.fn_set_notifications(true,true,true)')
    await register('fixture-token')
    assert.deepEqual(await targets(), [{token:'fixture-token'}])
    await register('rotated-token')
    await conn.query('select public.fn_clear_invalid_android_push($1,$2)',[device,'fixture-token'])
    assert.deepEqual(await targets(), [{token:'rotated-token'}])
    await staff('select public.fn_set_notifications(true,true,false)')
    assert.deepEqual(await targets(), [])
    await staff('select public.fn_set_notifications(true,true,true)')
    await conn.query('select public.fn_clear_invalid_android_push($1,$2)',[device,'rotated-token'])
    assert.deepEqual(await targets(), [])
    await register('fresh-token')
    await staff('select public.fn_revoke_device($1)',[device])
    assert.deepEqual(await targets(), [])
    await assert.rejects(() => register('stale-token'),{code:'42501'})
  } finally {
    await conn.query("select set_config('request.jwt.claims','{}',false)")
  }
  pass('T-12 recipient RLS, read one/all, token permissions, preference, rotation and revocation')
}
