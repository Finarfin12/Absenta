import { deepStrictEqual, equal, ok } from 'node:assert/strict'
import { createNotifyAppUpdateHandler, normalizeReleasePayload } from './index.ts'

const env: Record<string, string> = {
  ABSENTA_RELEASE_WEBHOOK_SECRET: 'fixture-release-secret',
  SUPABASE_URL: 'https://fixture.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role-key',
}

function makeRequest(body: unknown, secret: string | null = 'fixture-release-secret', method = 'POST') {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (secret !== null) headers.set('x-absenta-release-secret', secret)
  return new Request('https://fixture.invalid/functions/v1/notify-app-update', {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  })
}

Deno.test('ARP-01: rejects missing, wrong, or unconfigured secret without calling RPC', async () => {
  const handler = createNotifyAppUpdateHandler(name => env[name], () => {
    throw new Error('Unexpected network call')
  })

  equal((await handler(makeRequest({ version: '0.1.12' }, null))).status, 401)
  equal((await handler(makeRequest({ version: '0.1.12' }, ''))).status, 401)
  equal((await handler(makeRequest({ version: '0.1.12' }, 'wrong-secret'))).status, 401)
  equal((await handler(makeRequest({ version: '0.1.12' }, 'fixture-release-secret-extra'))).status, 401)
  equal((await handler(makeRequest({}, 'fixture-release-secret', 'GET'))).status, 405)
  equal((await handler(makeRequest({}, null, 'OPTIONS'))).status, 204)

  const missingSecretHandler = createNotifyAppUpdateHandler(
    name => (name === 'ABSENTA_RELEASE_WEBHOOK_SECRET' ? undefined : env[name]),
    () => {
      throw new Error('Unexpected network call')
    },
  )
  equal((await missingSecretHandler(makeRequest({ version: '0.1.12' }))).status, 401)
})

Deno.test('ARP-02: validates semver version and strips leading v', async () => {
  const handler = createNotifyAppUpdateHandler(name => env[name], () => {
    throw new Error('Unexpected network call')
  })

  for (const invalidVersion of ['', '   ', 'abc', '0.1', 'v0.1.12!', null, 123]) {
    const response = await handler(makeRequest({ version: invalidVersion }))
    equal(response.status, 400)
  }

  const normalized = normalizeReleasePayload({ version: 'v0.1.12' })
  equal(normalized.ok, true)
  if (normalized.ok) {
    equal(normalized.version, '0.1.12')
  }

  const prerelease = normalizeReleasePayload({ version: 'V0.2.0-beta.1' })
  equal(prerelease.ok, true)
  if (prerelease.ok) {
    equal(prerelease.version, '0.2.0-beta.1')
  }
})

Deno.test('ARP-03: normalizes markdown notes, truncates to 280 chars, and uses fallback when empty', () => {
  const emptyNotes = normalizeReleasePayload({ version: 'v0.1.12', notes: '   \n\n  ' })
  deepStrictEqual(emptyNotes, {
    ok: true,
    version: '0.1.12',
    title: 'Pembaruan Absenta v0.1.12 tersedia',
    body: 'Pembaruan Absenta v0.1.12 siap diunduh di menu Pengaturan.',
  })

  const markdownNotes = normalizeReleasePayload({
    version: '0.1.12',
    notes: '## Perbaikan\n- **Push** lebih cepat\n- Lihat [catatan](https://example.test/notes) `v0.1.12`',
  })
  deepStrictEqual(markdownNotes, {
    ok: true,
    version: '0.1.12',
    title: 'Pembaruan Absenta v0.1.12 tersedia',
    body: 'Perbaikan Push lebih cepat Lihat catatan v0.1.12',
  })

  const longNotes = normalizeReleasePayload({
    version: '0.1.12',
    title: '**Judul Rilis Khusus**',
    notes: 'A'.repeat(350),
  })
  equal(longNotes.ok, true)
  if (longNotes.ok) {
    equal(longNotes.title, 'Judul Rilis Khusus')
    ok(longNotes.body.length <= 280)
    ok(longNotes.body.endsWith('…'))
  }
})

Deno.test('ARP-04: calls fn_announce_app_update with service_role and returns announced/already_announced status', async () => {
  const calls: Array<{ url: string; auth: string | null; apikey: string | null; body: unknown }> = []
  let announced = false

  const handler = createNotifyAppUpdateHandler(name => env[name], async (input, init) => {
    const headers = new Headers(init?.headers)
    calls.push({
      url: String(input),
      auth: headers.get('Authorization'),
      apikey: headers.get('apikey'),
      body: JSON.parse(String(init?.body)),
    })

    if (!announced) {
      announced = true
      return Response.json({
        announced: true,
        already_announced: false,
        version: '0.1.12',
        notified_employees: 18,
      })
    }

    return Response.json({
      announced: false,
      already_announced: true,
      version: '0.1.12',
      notified_employees: 0,
    })
  })

  const first = await handler(makeRequest({ version: 'v0.1.12', notes: '- **Fix** sinkronisasi' }))
  equal(first.status, 200)
  deepStrictEqual(await first.json(), {
    announced: true,
    already_announced: false,
    version: '0.1.12',
    notified_employees: 18,
  })

  const second = await handler(makeRequest({ version: '0.1.12', notes: '- **Fix** sinkronisasi' }))
  equal(second.status, 200)
  deepStrictEqual(await second.json(), {
    announced: false,
    already_announced: true,
    version: '0.1.12',
    notified_employees: 0,
  })

  equal(calls.length, 2)
  equal(calls[0].url, 'https://fixture.invalid/rest/v1/rpc/fn_announce_app_update')
  equal(calls[0].auth, 'Bearer fixture-service-role-key')
  equal(calls[0].apikey, 'fixture-service-role-key')
  deepStrictEqual(calls[0].body, {
    p_version: '0.1.12',
    p_title: 'Pembaruan Absenta v0.1.12 tersedia',
    p_body: 'Fix sinkronisasi',
  })

  const failingHandler = createNotifyAppUpdateHandler(
    name => env[name],
    async () => new Response('db error', { status: 500 }),
  )
  equal((await failingHandler(makeRequest({ version: '0.1.13' }))).status, 502)
})
