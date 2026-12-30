const oauthUrl = 'https://oauth2.googleapis.com/token'
const fcmScope = 'https://www.googleapis.com/auth/firebase.messaging'
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

type ServiceAccount = { project_id: string; client_email: string; private_key: string }
type EmployeeRow = { id: string }
type CallerProfile = { id: string; role: string; is_super_admin: boolean; is_active: boolean }
type DeviceTarget = { device_id: string; token: string }
type Environment = (name: string) => string | undefined

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() || null
}

function base64url(value: Uint8Array) {
  return btoa(String.fromCharCode(...value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function googleAccessToken(account: ServiceAccount, fetcher: typeof fetch) {
  const encoder = new TextEncoder()
  const encode = (value: object) => base64url(encoder.encode(JSON.stringify(value)))
  const now = Math.floor(Date.now() / 1000)
  const assertion = encode({ alg: 'RS256', typ: 'JWT' }) + '.' +
    encode({ iss: account.client_email, scope: fcmScope, aud: oauthUrl, iat: now, exp: now + 3600 })
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(pem), char => char.charCodeAt(0)),
    { name: 'RSASSA-PKCS1_v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('RSASSA-PKCS1_v1_5', privateKey, encoder.encode(assertion))
  const result = await fetcher(oauthUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertion + '.' + base64url(new Uint8Array(signature)),
    }),
  })
  const data = result.ok ? await result.json() : null
  if (typeof data?.access_token !== 'string') throw new Error('Google OAuth request failed')
  return data.access_token as string
}

function invalidTarget(status: number, details: unknown) {
  if (status !== 400 && status !== 404) return false
  if (!Array.isArray(details)) return false
  return details.some(item => (
    item?.['@type'] === 'type.googleapis.com/google.firebase.fcm.v1.FcmError' && item.errorCode === 'UNREGISTERED'
  ) || (
    status === 400 && item?.['@type'] === 'type.googleapis.com/google.rpc.BadRequest' &&
    Array.isArray(item.fieldViolations) && item.fieldViolations.some((violation: { field?: string }) => violation.field === 'message.token')
  ))
}

export function validateAnnouncementInput(payload: unknown): {
  ok: true
  title: string
  body: string
  business_unit_id: string | null
} | {
  ok: false
  message: string
} {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Format permintaan tidak valid.' }
  }
  const input = payload as Record<string, unknown>
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  const rawUnit = input.business_unit_id

  if (title.length < 3 || title.length > 120) {
    return { ok: false, message: 'Judul pengumuman harus 3 sampai 120 karakter.' }
  }
  if (body.length < 5 || body.length > 500) {
    return { ok: false, message: 'Pesan pengumuman harus 5 sampai 500 karakter.' }
  }
  if (rawUnit !== undefined && rawUnit !== null && rawUnit !== '') {
    if (typeof rawUnit !== 'string' || !uuidPattern.test(rawUnit)) {
      return { ok: false, message: 'Bisnis unit tujuan tidak valid.' }
    }
    return { ok: true, title, body, business_unit_id: rawUnit }
  }
  return { ok: true, title, body, business_unit_id: null }
}

export function createBroadcastAnnouncementHandler(env: Environment, fetcher = fetch) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }
    if (request.method !== 'POST') {
      return reply({ error: 'method_not_allowed', message: 'Metode tidak diizinkan.' }, 405)
    }

    const token = extractBearerToken(request)
    if (!token) {
      return reply({ error: 'unauthorized', message: 'Sesi masuk tidak ditemukan.' }, 401)
    }

    const url = env('SUPABASE_URL')
    const anonKey = env('SUPABASE_ANON_KEY')
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !anonKey || !serviceKey) {
      return reply({ error: 'server_misconfigured', message: 'Konfigurasi server belum lengkap.' }, 500)
    }

    async function db<T>(route: string, body?: object): Promise<T> {
      const result = await fetcher(`${url}/rest/v1/${route}`, {
        method: body ? 'POST' : 'GET',
        headers: {
          apikey: serviceKey!,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          ...(body ? { Prefer: 'return=minimal' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      })
      if (!result.ok) throw new Error('Database request failed')
      return result.status === 204 || (result.headers.get('content-length') === '0')
        ? undefined as T
        : await result.json() as T
    }

    // 1. Validate caller JWT via Supabase Auth
    let authUserId: string
    try {
      const authRes = await fetcher(`${url}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(8000),
      })
      if (!authRes.ok) {
        return reply({ error: 'unauthorized', message: 'Sesi masuk tidak valid.' }, 401)
      }
      const authData = await authRes.json() as { id?: string }
      if (!authData?.id || !uuidPattern.test(authData.id)) {
        return reply({ error: 'unauthorized', message: 'Sesi masuk tidak valid.' }, 401)
      }
      authUserId = authData.id
    } catch {
      return reply({ error: 'unauthorized', message: 'Sesi masuk tidak dapat diverifikasi.' }, 401)
    }

    // 2. Authorize caller: active HR, GM, or super admin
    let caller: CallerProfile | undefined
    try {
      const rows = await db<CallerProfile[]>(
        `employees?select=id,role,is_super_admin,is_active&auth_user_id=eq.${authUserId}`,
      )
      caller = rows[0]
    } catch {
      return reply({ error: 'server_error', message: 'Profil pemanggil gagal diperiksa.' }, 502)
    }

    const allowed = !!caller && caller.is_active && (
      caller.role === 'hr' || caller.role === 'gm' || caller.is_super_admin === true
    )
    if (!allowed) {
      return reply(
        { error: 'forbidden', message: 'Hanya HR, GM, atau Admin Aplikasi Utama yang dapat mengirim pengumuman.' },
        403,
      )
    }

    // 3. Validate JSON input
    let rawPayload: unknown
    try {
      const rawText = await request.text()
      if (!rawText || rawText.length > 4096) {
        return reply({ error: 'invalid_input', message: 'Permintaan tidak valid.' }, 400)
      }
      rawPayload = JSON.parse(rawText)
    } catch {
      return reply({ error: 'invalid_input', message: 'Format JSON tidak valid.' }, 400)
    }

    const validated = validateAnnouncementInput(rawPayload)
    if (!validated.ok) {
      return reply({ error: 'invalid_input', message: validated.message }, 400)
    }

    try {
      // 4. Query target active employees
      const unitFilter = validated.business_unit_id
        ? `&business_unit_id=eq.${validated.business_unit_id}`
        : ''
      const employees = await db<EmployeeRow[]>(`employees?select=id&is_active=eq.true${unitFilter}`)
      if (!employees.length) {
        return reply({ notified_employees: 0, push_eligible: 0, push_sent: 0, push_failed: 0 }, 200)
      }

      // 5. Insert in-app notifications into public.notifications
      const notificationsPayload = employees.map(employee => ({
        recipient_id: employee.id,
        type: 'holiday_announcement',
        title: validated.title,
        body: validated.body,
        is_read: false,
      }))
      const chunkSize = 200
      for (let i = 0; i < notificationsPayload.length; i += chunkSize) {
        const chunk = notificationsPayload.slice(i, i + chunkSize)
        const insertRes = await fetcher(`${url}/rest/v1/notifications`, {
          method: 'POST',
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify(chunk),
          signal: AbortSignal.timeout(10_000),
        })
        if (!insertRes.ok) throw new Error('Notification insert failed')
      }

      // 6. Gather eligible Android push targets from device_tokens via RPC
      const targetDevices: DeviceTarget[] = []
      const seenTokens = new Set<string>()
      for (const employee of employees) {
        const devices = await db<DeviceTarget[]>('rpc/fn_android_push_targets', { p_recipient: employee.id })
        for (const device of devices) {
          if (device.token && !seenTokens.has(device.token)) {
            seenTokens.add(device.token)
            targetDevices.push(device)
          }
        }
      }

      const pushEligible = targetDevices.length
      const accountJson = env('FCM_SERVICE_ACCOUNT_JSON')
      const mode = env('ABSENTA_FCM_MODE') ?? 'mock'
      if (mode === 'mock' || !accountJson || pushEligible === 0) {
        return reply({
          notified_employees: employees.length,
          push_eligible: pushEligible,
          push_sent: 0,
          push_failed: 0,
        }, 200)
      }
      if (mode !== 'test' && mode !== 'live') {
        throw new Error('Invalid push mode')
      }

      const account: ServiceAccount = JSON.parse(accountJson)
      if (!/^[a-z][a-z0-9-]+$/.test(account.project_id)) {
        throw new Error('Invalid Firebase project')
      }
      const accessToken = await googleAccessToken(account, fetcher)
      const selected = mode === 'test' ? targetDevices.slice(0, 10) : targetDevices
      const tag = `absenta_announcement_${Date.now()}`

      let pushSent = 0
      let pushFailed = 0
      for (const device of selected) {
        try {
          const result = await fetcher(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
            method: 'POST',
            signal: AbortSignal.timeout(8000),
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: device.token,
                data: {
                  type: 'holiday_announcement',
                  title: validated.title,
                  body: validated.body,
                },
                notification: {
                  title: validated.title,
                  body: validated.body,
                },
                android: {
                  priority: 'HIGH',
                  notification: {
                    tag,
                    channel_id: 'absenta_leave',
                  },
                },
              },
            }),
          })
          if (result.ok) {
            pushSent++
          } else {
            const errorDetails = (await result.json().catch(() => null))?.error?.details
            if (invalidTarget(result.status, errorDetails)) {
              await db('rpc/fn_clear_invalid_android_push', {
                p_device: device.device_id,
                p_token: device.token,
              }).catch(() => undefined)
            }
            pushFailed++
          }
        } catch {
          pushFailed++
        }
      }

      return reply({
        notified_employees: employees.length,
        push_eligible: pushEligible,
        push_sent: pushSent,
        push_failed: pushFailed,
      }, 200)
    } catch {
      return reply({ error: 'broadcast_failed', message: 'Pengumuman belum bisa dikirim saat ini.' }, 502)
    }
  }
}

if (import.meta.main) {
  Deno.serve(createBroadcastAnnouncementHandler(name => Deno.env.get(name)))
}
