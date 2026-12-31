import { deepStrictEqual, equal, ok } from 'node:assert/strict'
import { createHandler, invalidTarget, pushMessage } from './index.ts'

const id = '81000000-0000-4000-8000-000000000001'
const requestId = '81000000-0000-4000-8000-000000000002'
const row = { id, recipient_id: id, reference_request_id: requestId, type: 'approval_needed' }
const env: Record<string, string> = {
  ABSENTA_PUSH_WEBHOOK_SECRET: 'fixture-secret',
  SUPABASE_URL: 'https://fixture.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-role',
}
const endpoint = (secret = 'fixture-secret', table = 'notifications') => new Request('https://fixture.invalid/function', {
  method: 'POST', headers: { 'x-absenta-webhook-secret': secret },
  body: JSON.stringify({ type: 'INSERT', schema: 'public', table, record: { id, recipient_id: 'untrusted' } }),
})

Deno.test('webhook authenticates and validates before contacting dependencies', async () => {
  const handler = createHandler(name => env[name], () => { throw new Error('Unexpected network call') })
  equal((await handler(endpoint('wrong'))).status, 401)
  equal((await handler(endpoint('fixture-secret', 'employees'))).status, 400)
  equal((await handler(new Request('https://fixture.invalid/function'))).status, 405)
})

Deno.test('mock re-reads event by ID, uses authoritative recipient and makes no FCM call', async () => {
  const handler = createHandler(name => env[name], async (input, init) => {
    const url = new URL(String(input))
    equal(url.hostname, 'fixture.invalid')
    if (url.pathname.endsWith('notifications')) {
      equal(url.searchParams.get('id'), 'eq.' + id)
      return Response.json([row])
    }
    ok(url.pathname.endsWith('fn_android_push_targets'))
    deepStrictEqual(JSON.parse(String(init?.body)), { p_recipient: row.recipient_id })
    return Response.json([{ device_id: id, token: 'fixture-token' }])
  })
  deepStrictEqual(await (await handler(endpoint())).json(), { status: 'mock', eligible: 1, sent: 0 })
})

Deno.test('FCM data opens the request and invalid targets are distinguished from invalid payloads', () => {
  const result = pushMessage(row, 'fixture-token')
  deepStrictEqual(result.message.data, { notification_id: id, request_id: requestId, type: 'approval_needed' })
  equal(result.message.android.notification.channel_id, 'absenta_alerts_v2')
  equal(result.message.android.notification.sound, 'default')
  const fcm = 'type.googleapis.com/google.firebase.fcm.v1.FcmError'
  const badRequest = 'type.googleapis.com/google.rpc.BadRequest'
  equal(invalidTarget(404, [{ '@type': fcm, errorCode: 'UNREGISTERED' }]), true)
  equal(invalidTarget(400, [{ '@type': badRequest, fieldViolations: [{ field: 'message.token' }] }]), true)
  equal(invalidTarget(400, [{ '@type': fcm, errorCode: 'INVALID_ARGUMENT' }]), false)
  equal(invalidTarget(400, [{ '@type': badRequest, fieldViolations: [{ field: 'message.data' }] }]), false)
  equal(invalidTarget(503, []), false)
})

Deno.test('test delivery signs the Google assertion, caps at ten and clears only the failed token', async () => {
  const keys = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
  }, true, ['sign', 'verify'])
  const pem = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey('pkcs8', keys.privateKey))))
  const devices = Array.from({ length: 12 }, (_, index) => ({ device_id: String(index), token: 'token-' + index }))
  const settings = { ...env, ABSENTA_FCM_MODE: 'test', FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
    project_id: 'fixture-project', client_email: 'fixture@example.test', private_key: pem,
  }) } as Record<string, string>
  let attempts = 0
  let cleared = 0
  const handler = createHandler(name => settings[name], async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('notifications')) return Response.json([row])
    if (url.pathname.endsWith('fn_android_push_targets')) return Response.json(devices)
    if (url.pathname.endsWith('fn_clear_invalid_android_push')) {
      deepStrictEqual(JSON.parse(String(init?.body)), { p_device: '0', p_token: 'token-0' })
      cleared++
      return new Response(null, { status: 204 })
    }
    if (url.href === 'https://oauth2.googleapis.com/token') {
      const assertion = new URLSearchParams(init?.body as URLSearchParams).get('assertion')!
      const [head, claims, sig] = assertion.split('.')
      const decode = (str: string) => Uint8Array.from(atob(str.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
      equal(JSON.parse(new TextDecoder().decode(decode(claims))).aud, url.href)
      ok(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', keys.publicKey, decode(sig), new TextEncoder().encode(head + '.' + claims)))
      return Response.json({ access_token: 'fixture-access' })
    }
    equal(url.href, 'https://fcm.googleapis.com/v1/projects/fixture-project/messages:send')
    const token = JSON.parse(String(init?.body)).message.token
    equal(token, 'token-' + attempts++)
    return token === 'token-0' ? Response.json({ error: { details: [{
      '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED',
    }] } }, { status: 404 }) : Response.json({ name: 'fixture-delivery' })
  })
  const response = await handler(endpoint())
  equal(response.status, 200)
  deepStrictEqual(await response.json(), { status: 'test', eligible: 12, attempted: 10, sent: 9, invalid: 1, failed: 0 })
  equal(cleared, 1)
})
