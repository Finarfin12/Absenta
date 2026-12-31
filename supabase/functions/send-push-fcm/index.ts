const oauthUrl = 'https://oauth2.googleapis.com/token'
const scope = 'https://www.googleapis.com/auth/firebase.messaging'
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type ServiceAccount = { project_id: string; client_email: string; private_key: string }
type Notification = { id: string; recipient_id: string; type: string; title: string; body: string; reference_request_id: string | null }
type Device = { device_id: string; token: string }
type Environment = (name: string) => string | undefined

function base64url(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function googleAccessToken(account: ServiceAccount, fetcher: typeof fetch) {
  const encoder = new TextEncoder()
  const encode = (value: object) => base64url(encoder.encode(JSON.stringify(value)))
  const now = Math.floor(Date.now() / 1000)
  const assertion = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encode({ iss: account.client_email, scope, aud: oauthUrl, iat: now, exp: now + 3600 })
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
  const privateKey = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(pem), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, encoder.encode(assertion))
  const result = await fetcher(oauthUrl, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertion + '.' + base64url(new Uint8Array(signature)) }),
  })
  const data = result.ok ? await result.json() : null
  if (typeof data?.access_token !== 'string') throw new Error('Google OAuth request failed')
  return data.access_token as string
}

export function pushMessage(row: Notification, token: string) {
  const isPublicNotice = row.type === 'app_update' || row.type === 'holiday_announcement'
  const title = isPublicNotice && row.title ? row.title : 'Absenta'
  const body = isPublicNotice && row.body
    ? row.body
    : row.type === 'approval_reminder'
      ? 'Ada pengajuan cuti yang menunggu persetujuan Anda.'
      : 'Ada pembaruan pengajuan cuti.'
  return { message: {
    token,
    data: { notification_id: row.id, request_id: row.reference_request_id ?? '', type: row.type },
    // Only a brief prompt is shown on a locked device for personal leave details.
    notification: { title, body },
    android: { priority: 'HIGH', notification: { tag: row.id, channel_id: 'absenta_alerts_v2', sound: 'default' } },
  } }
}

export function invalidTarget(status: number, details: unknown) {
  if (status !== 400 && status !== 404) return false
  if (!Array.isArray(details)) return false
  return details.some(item => (
    item?.['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError' && item.errorCode === 'UNREGISTERED'
  ) || (
    status === 400 && item?.['@type'] === 'type.googleapis.com/google.rpc.BadRequest' &&
    Array.isArray(item.fieldViolations) && item.fieldViolations.some((violation: { field?: string }) => violation.field === 'message.token')
  ))
}

export function createHandler(env: Environment, fetcher = fetch) {
  return async (request: Request) => {
    const reply = (status: number, body: object) => Response.json(body, { status })
    if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
    const secret = env('ABSENTA_PUSH_WEBHOOK_SECRET')
    if (!secret || request.headers.get('x-absenta-webhook-secret') !== secret) {
      return reply(401, { error: 'unauthorized' })
    }
    const payload = await request.json().catch(() => null)
    const id = payload?.record?.id
    if (payload?.type !== 'INSERT' || payload.schema !== 'public' || payload.table !== 'notifications' ||
      typeof id !== 'string' || !uuid.test(id)) return reply(400, { error: 'invalid_event' })

    try {
      const url = env('SUPABASE_URL')
      const key = env('SUPABASE_SERVICE_ROLE_KEY')
      if (!url || !key) throw new Error('Database configuration missing')
      async function db<T>(route: string, body?: object): Promise<T> {
        const result = await fetcher(url + '/rest/v1/' + route, {
          method: body ? 'POST' : 'GET',
          headers: { apikey: key!, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000),
        })
        if (!result.ok) throw new Error('Database request failed')
        return result.status === 204 ? undefined as T : await result.json()
      }
      const [row] = await db<Notification[]>('notifications?select=id,recipient_id,type,title,body,reference_request_id&id=eq.' + id)
      if (!row) return reply(200, { status: 'missing', eligible: 0, sent: 0 })
      if (row.type === 'holiday_announcement') {
        return reply(200, { status: 'handled_by_broadcast', eligible: 0, sent: 0 })
      }
      const devices = await db<Device[]>('rpc/fn_android_push_targets', { p_recipient: row.recipient_id })
      const accountJson = env('FCM_SERVICE_ACCOUNT_JSON')
      const mode = env('ABSENTA_FCM_MODE') ?? 'mock'
      if (mode === 'mock' || !accountJson) return reply(200, { status: 'mock', eligible: devices.length, sent: 0 })
      if (mode !== 'test' && mode !== 'live') throw new Error('Invalid push mode')
      if (!devices.length) return reply(200, { status: mode, eligible: 0, sent: 0 })
      const account: ServiceAccount = JSON.parse(accountJson)
      if (!/^[a-z][a-z0-9-]+$/.test(account.project_id)) throw new Error('Invalid Firebase project')
      const accessToken = await googleAccessToken(account, fetcher)
      const selected = mode === 'test' ? devices.slice(0, 10) : devices
      let sent = 0
      let invalid = 0
      let failed = 0
      for (const device of selected) {
        try {
          const result = await fetcher('https://fcm.googleapis.com/v1/projects/' + account.project_id + '/messages:send', {
            method: 'POST', signal: AbortSignal.timeout(8000),
            headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
            body: JSON.stringify(pushMessage(row, device.token)),
          })
          if (result.ok) sent++
          else if (invalidTarget(result.status, (await result.json().catch(() => null))?.error?.details)) {
            await db('rpc/fn_clear_invalid_android_push', { p_device: device.device_id, p_token: device.token })
            invalid++
          } else failed++
        } catch {
          failed++
        }
      }
      return reply(failed ? 502 : 200, { status: mode, eligible: devices.length, attempted: selected.length, sent, invalid, failed })
    } catch {
      return reply(502, { error: 'push_unavailable' })
    }
  }
}

if (import.meta.main) Deno.serve(createHandler(name => Deno.env.get(name)))
