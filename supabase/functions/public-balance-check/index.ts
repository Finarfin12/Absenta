import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(url, serviceKey, options)
const authKey = Deno.env.get('SUPABASE_ANON_KEY')!
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-absenta-test',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

class RequestError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code) }
}

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers })
}

function input(value: unknown, limit: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw new RequestError('invalid_input')
  return value.trim()
}

function normalizeName(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
}

function sixDigits() {
  const buffer = new Uint32Array(1)
  do { crypto.getRandomValues(buffer) } while (buffer[0] >= 4_294_000_000)
  return String(buffer[0] % 1_000_000).padStart(6, '0')
}

async function otpHash(id: string, code: string) {
  const encoder = new TextEncoder()
  const secret = Deno.env.get('ABSENTA_OTP_SECRET') ?? serviceKey
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode('absenta-balance:' + id + ':' + code)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(name, args)
  if (error) throw error
  return data as T
}

function allowTestDelivery(request: Request, employeeCode: string, email: string) {
  const testKey = Deno.env.get('ABSENTA_TEST_DELIVERY_KEY')
  return !!testKey && request.headers.get('x-absenta-test') === testKey &&
    /^TEST-ABS-[A-Z0-9-]+$/.test(employeeCode) && /^test-abs-[a-z0-9-]+@example\.test$/.test(email)
}

function parseSender(raw: string): { name: string; email: string } {
  const match = /^\s*(.+?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(raw)
  if (match) return { name: match[1].replace(/^["']|["']$/g, '').trim() || 'Absenta', email: match[2].trim() }
  return { name: 'Absenta', email: raw.trim() }
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!))
}

function renderOtpEmail(title: string, intro: string, code: string, footer: string) {
  const safeTitle = escapeHtml(title)
  const safeIntro = escapeHtml(intro)
  const safeCode = escapeHtml(code)
  const safeFooter = escapeHtml(footer)
  const text = `${intro}\n\n${code}\n\n${footer}`
  const html = `<!doctype html>
<html lang="id">
<body style="margin:0;padding:24px 16px;background:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
    <tr>
      <td style="padding:24px 24px 8px 24px;">
        <div style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#2563eb;">Absenta</div>
        <h1 style="margin:6px 0 0 0;font-size:20px;line-height:1.3;color:#111827;">${safeTitle}</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:8px 24px 16px 24px;font-size:14px;line-height:1.6;color:#374151;">
        ${safeIntro}
      </td>
    </tr>
    <tr>
      <td style="padding:0 24px 16px 24px;">
        <div style="background:#f8fafc;border:1.5px dashed #94a3b8;border-radius:10px;padding:18px 16px;text-align:center;">
          <div style="font-size:11px;color:#64748b;margin-bottom:8px;">Ketuk atau klik kode di bawah untuk menyalin</div>
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#0f172a;user-select:all;-webkit-user-select:all;-moz-user-select:all;">${safeCode}</div>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:0 24px 24px 24px;font-size:12px;line-height:1.5;color:#6b7280;">
        ${safeFooter}
      </td>
    </tr>
  </table>
</body>
</html>`
  return { text, html }
}

async function deliver(email: string, subject: string, message: string, html?: string) {
  const from = Deno.env.get('ABSENTA_MAIL_FROM')?.trim() || 'Absenta <noreply@arsipkreatif.web.id>'
  if (!from || /@[^@]+\.(?:test|invalid)$/i.test(email)) throw new RequestError('delivery_unavailable', 503)

  const brevoKey = Deno.env.get('BREVO_API_KEY')?.trim()
  if (brevoKey) {
    const sender = parseSender(from)
    const payload: Record<string, unknown> = { sender, to: [{ email }], subject, textContent: message }
    if (html) payload.htmlContent = html
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new RequestError('delivery_unavailable', 503)
    return
  }

  const resendKey = Deno.env.get('RESEND_API_KEY')?.trim()
  if (!resendKey) throw new RequestError('delivery_unavailable', 503)
  const payload: Record<string, unknown> = { from, to: [email], subject, text: message }
  if (html) payload.html = html
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + resendKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new RequestError('delivery_unavailable', 503)
}

type Employee = { id: string; auth_user_id: string | null; full_name: string; email: string | null; confirmed_email: string | null; is_active: boolean }

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply({ error: 'invalid_input' }, 405)
  try {
    const raw = await request.text()
    if (raw.length > 4096) throw new RequestError('invalid_input', 413)
    const body = JSON.parse(raw)
    if (body.action === 'verify') {
      const id = input(body.challenge, 36).toLowerCase()
      const code = input(body.code, 6)
      if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) || !/^\d{6}$/.test(code)) {
        throw new RequestError('code_invalid')
      }
      const balance = await rpc('fn_verify_public_otp', { p_id: id, p_hash: await otpHash(id, code) })
      if (!balance) throw new RequestError('code_invalid')
      return reply({ balance })
    }

    const employeeCode = input(body.employeeCode, 80)
    const [employee] = await rpc<Employee[]>('fn_employee_auth', { p_code: employeeCode })
    if (body.action === 'login') {
      if (typeof body.password !== 'string' || !body.password || body.password.length > 256) throw new RequestError('credentials_invalid')
      const client = createClient(url, authKey, options)
      const { data, error } = await client.auth.signInWithPassword({
        email: employee?.email ?? 'absenta-no-account@example.invalid', password: body.password,
      })
      if (error?.status === 429) throw new RequestError('rate_limited', 429)
      if (error || !data.session || !employee || data.user?.id !== employee.auth_user_id) throw new RequestError('credentials_invalid', 401)
      if (!employee.is_active) {
        await client.auth.signOut({ scope: 'local' })
        throw new RequestError('inactive', 403)
      }
      return reply({ session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } })
    }

    if (body.action === 'recover') {
      const email = input(body.email, 254).toLowerCase()
      if (!employee?.is_active || employee.confirmed_email?.toLowerCase() !== email) return reply({ sent: true })
      const allowed = await rpc<boolean>('fn_issue_public_otp', {
        p_id: crypto.randomUUID(), p_employee: employee.id, p_hash: 'recovery', p_purpose: 'recovery',
      })
      if (!allowed) return reply({ sent: true })
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email })
      if (error || !data.properties.email_otp) throw new RequestError('delivery_unavailable', 503)
      const code = data.properties.email_otp
      if (allowTestDelivery(request, employeeCode, email)) return reply({ sent: true, testCode: code })
      const mail = renderOtpEmail(
        'Atur ulang kata sandi',
        'Gunakan kode verifikasi berikut untuk mengatur ulang kata sandi akun Absenta Anda:',
        code,
        'Abaikan email ini jika Anda tidak meminta pengaturan ulang kata sandi.',
      )
      await deliver(email, 'Atur ulang kata sandi Absenta', mail.text, mail.html)
      return reply({ sent: true })
    }

    if (body.action !== 'start') throw new RequestError('invalid_input')
    const name = normalizeName(input(body.name, 200))
    if (!employee?.is_active || normalizeName(employee.full_name) !== name) throw new RequestError('identity_invalid')
    const { data: settings, error } = await admin.from('app_settings').select('require_otp_public_balance').eq('id', 1).single()
    if (error) throw error
    if (!settings.require_otp_public_balance) {
      return reply({ balance: await rpc('fn_public_balance', { p_employee: employee.id }) })
    }
    const email = employee.confirmed_email
    if (!email) throw new RequestError('delivery_unavailable', 503)
    const id = crypto.randomUUID()
    const code = sixDigits()
    const issued = await rpc<boolean>('fn_issue_public_otp', {
      p_id: id, p_employee: employee.id, p_hash: await otpHash(id, code), p_purpose: 'balance',
    })
    if (!issued) throw new RequestError('rate_limited', 429)
    if (allowTestDelivery(request, employeeCode, email)) return reply({ challenge: id, testCode: code })
    try {
      const mail = renderOtpEmail(
        'Kode cek saldo cuti',
        'Masukkan kode verifikasi berikut untuk melihat saldo cuti Anda di Absenta:',
        code,
        'Kode ini berlaku selama 5 menit. Jangan bagikan kode ini kepada siapa pun.',
      )
      await deliver(email, 'Kode cek saldo Absenta', mail.text, mail.html)
    } catch {
      await admin.from('public_otp_codes').update({ consumed_at: new Date().toISOString() }).eq('id', id)
      throw new RequestError('delivery_unavailable', 503)
    }
    return reply({ challenge: id })
  } catch (error) {
    if (error instanceof RequestError) return reply({ error: error.code }, error.status)
    if (error instanceof SyntaxError) return reply({ error: 'invalid_input' }, 400)
    return reply({ error: 'unavailable' }, 503)
  }
})
