import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { preview } from 'vite'
import { mockReviewService, verifyReviewFlows } from './check-ui-review.mjs'
import { mockLeaveService, verifyLeaveFlows } from './check-ui-leave.mjs'

import { mockNotifications, verifyNotifications } from './check-ui-notifications.mjs'

const output = path.resolve(process.argv[2] ?? '.qa/screenshots')
const phase2 = process.argv.includes('--phase2')
const phase4 = process.argv.includes('--phase4')
const phase3 = process.argv.includes('--phase3')
const superAdmin = process.argv.includes('--super-admin')
await mkdir(output, { recursive: true })
const port = Number(process.env.ABSENTA_UI_PORT ?? 14320)
const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
const origin = 'http://127.0.0.1:' + port + '/'
const browser = await chromium.launch()
const people = [
  ['STAFF', 'staff', false, ['PM Unit', 'HR', 'GM']],
  ['ADMIN', 'staff', true, ['AM', 'PM Unit', 'HR', 'GM']],
  ['AM', 'am', false, ['PM Unit', 'HR', 'GM']],
  ['PM', 'pm', false, ['HR', 'GM']],
  ['HR', 'hr', false, []],
  ['GM', 'gm', false, []],
]
if (phase3) people.push(['PM2', 'pm', false, ['HR', 'GM']])
if (superAdmin) people.push(['SUPER', 'staff', false, ['PM Unit', 'HR', 'GM']])
const dimensions = [['desktop', 1440, 900], ['android', 390, 844]]
const prefs = { inapp: true, windows: true, android: true }
const balance = { quota: 12, used: 2, pending: 1, available: 9 }
const passwordBefore = 'test-password-before'
const passwordAfter = 'test-password-after'

async function mock(context, platform, leaveService, notificationService) {
  let person = people[0]
  let password = passwordBefore
  let devices = [
    { id: 'device-current', platform, device_name: platform === 'android' ? 'Android' : 'Desktop', last_active_at: '2026-12-30T08:20:00Z' },
    { id: 'device-other', platform: 'windows', device_name: 'Desktop kantor', last_active_at: '2026-12-29T03:18:00Z' },
  ]
  let preferences = { ...prefs }
  let settings = { approval_mode: 'parallel', require_otp_public_balance: true, default_annual_quota: 12, updated_at: '2026-12-30T08:12:00Z' }
  const userId = '20000000-0000-4000-8000-000000000001'
  const user = () => ({ id: userId, aud: 'authenticated', role: 'authenticated', email: 'test-abs-staff@example.test', app_metadata: {}, user_metadata: {}, identities: [] })
  const tokens = () => {
    const encoded = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    return {
      access_token: encoded({ alg: 'HS256', typ: 'JWT' }) + '.' + encoded({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 }) + '.dGVzdA',
      refresh_token: 'mock-refresh-token', token_type: 'bearer', expires_in: 3600, user: user(),
    }
  }
  await context.routeWebSocket(/wss:\/\/[^/]+\.supabase\.co\/realtime\/v1\/websocket/, ws => {
    if (notificationService) notificationService.routeSocket(ws)
    else if (leaveService) leaveService.routeSocket(ws, person[0])
    else ws.close()
  })
  await context.route('https://*.supabase.co/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const { pathname } = url
    const body = request.headers()['content-type']?.includes('application/json') ? request.postDataJSON() : null
    const send = (json, status = 200) => route.fulfill({ status, json, headers: { 'Access-Control-Allow-Origin': '*' } })
    if (pathname === '/functions/v1/public-balance-check') {
      switch (body.action) {
        case 'start':
          if (body.name !== 'TEST-ABS-STAFF' || body.employeeCode !== 'TEST-ABS-STAFF') return send({ error: 'identity_invalid' }, 400)
          return send(settings.require_otp_public_balance ? { challenge: 'mock-challenge' } : { balance })
        case 'verify':
          return body.code === '123456' ? send({ balance }) : send({ error: 'code_invalid' }, 400)
        case 'recover': return send({ sent: true })
        case 'login': {
          if (body.employeeCode === 'TEST-ABS-INACTIVE') return send({ error: 'inactive' }, 403)
          const employee = people.find(([code]) => 'TEST-ABS-' + code === body.employeeCode)
          if (!employee || body.password !== password) return send({ error: 'credentials_invalid' }, 401)
          person = employee
          return send({ session: tokens() })
        }
      }
    }
    if (pathname === '/auth/v1/user') {
      if (request.method() === 'PUT' && body.password) {
        if (body.current_password && body.current_password !== password) {
          return send({ code: 'invalid_credentials', msg: 'Invalid credentials' }, 400)
        }
        password = body.password
      }
      return send({ user: user() })
    }
    if (pathname === '/auth/v1/verify') return body.token === '123456'
      ? send(tokens()) : send({ code: 'otp_expired', msg: 'Invalid OTP' }, 403)
    if (pathname === '/auth/v1/logout') return send(null)
    const inbox = notificationService?.route({ pathname, url, request, body, route, send })
    if (inbox) return inbox
    if (pathname.endsWith('/notifications')) return request.method() === 'HEAD'
      ? route.fulfill({ status: 200, headers: { 'Content-Range': '*/0', 'Access-Control-Allow-Origin': '*' } })
      : send([])
    if (pathname.endsWith('/fn_my_super_admin')) return send(person[0] === 'SUPER')
    if ((phase3 || phase4 || superAdmin) && leaveService) {
      const response = leaveService.route({ pathname, url, body, send, person, route, request })
      if (response) return response
    }
    if (pathname === '/rest/v1/employees') {
      return send([{
        id: '10000000-0000-4000-8000-00000000000' + (person[0] === 'ADMIN' ? '2' : '1'),
        full_name: 'TEST-ABS-' + person[0], employee_code: 'TEST-ABS-' + person[0],
        role: person[1], notification_preferences: preferences, job_titles: { name: person[2] ? 'Administrasi' : 'Operasional', requires_am_approval: person[2] },
        business_units: { name: 'TEST-Unit Operasional' },
      }])
    }
    if (pathname.endsWith('/fn_register_device')) {
      if (!devices.some(device => device.id === 'device-current')) {
        devices.unshift({ id: 'device-current', platform, device_name: platform === 'android' ? 'Android' : 'Desktop', last_active_at: '2026-12-30T08:20:00Z' })
      }
      return send('device-current')
    }
    if (pathname.endsWith('/device_tokens')) return send(devices)
    if (pathname.endsWith('/fn_revoke_device')) {
      devices = devices.filter(device => device.id !== body.p_device)
      return send(true)
    }
    if (pathname.endsWith('/fn_set_notifications')) {
      preferences = { inapp: body.p_inapp, windows: body.p_windows, android: body.p_android }
      return send(preferences)
    }
    if (pathname.endsWith('/app_settings')) {
      if (body) settings = { ...settings, ...body, updated_at: '2026-12-30T08:30:00Z' }
      return send(request.method() === 'PATCH' ? [settings] : settings)
    }
    if (!phase3 && leaveService) {
      const response = leaveService.route({ pathname, url, body, send, person, route, request })
      if (response) return response
    }
    if (pathname.endsWith('/fn_delegation_workspace')) return send({ candidates: [], delegations: [] })
    if (pathname.endsWith('/fn_leave_calendar')) return send({ holidays: [], leaves: [] })
    throw new Error('Unexpected endpoint ' + pathname)
  })
}

let verifiedScreenshots = 0
async function verifyLayout(page, filename, width, height) {
  await page.evaluate(() => document.fonts.ready)
  const findings = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  assert.deepEqual(findings.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(node => node.target) })), [], filename)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true, filename + ' overflow')
  const data = await page.screenshot({ path: path.join(output, filename + '.png'), animations: 'disabled' })
  assert.equal(data.readUInt32BE(16), width)
  assert.equal(data.readUInt32BE(20), height)
  verifiedScreenshots++
}

async function login(page, code, password = passwordBefore, openProfile = true) {
  await page.goto(origin + '#/masuk')
  await page.getByLabel('ID karyawan').fill('TEST-ABS-' + code)
  await page.locator('input[name=password]').fill(password)
  await page.getByRole('button', { name: 'Masuk', exact: true }).click()
  const role = people.find(([id]) => id === code)[1]
  await expect(page.getByRole('heading', { name: 'Beranda ' + (role === 'staff' ? 'Staf' : role.toUpperCase()) })).toBeVisible()
  if (!openProfile) return
  await page.getByRole('link', { name: 'Lihat profil' }).click()
  await expect(page.getByRole('heading', { name: 'Identitas' })).toBeVisible()
}

async function verifySuperAdmin(page, screenshot) {
  await login(page, 'SUPER')
  const identity = page.getByRole('region', { name: 'Identitas' })
  await expect(identity.getByText('Staf', { exact: true })).toBeVisible()
  await expect(identity.getByText('Operasional', { exact: true })).toBeVisible()
  await expect(identity.getByText(/HR|Super Admin/i)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Jalur Penyetuju Saya' }).getByRole('listitem')).toHaveText(['PM Unit', 'HR', 'GM'])
  await screenshot('profil')

  await page.goto(origin + '#/beranda')
  const nav = page.getByRole('navigation', { name: 'Navigasi cuti' })
  await expect(nav.getByRole('link', { name: 'Laporan' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Antrean persetujuan' })).toHaveCount(0)
  await nav.getByRole('link', { name: 'Administrasi' }).click()
  await expect(page.getByRole('heading', { name: 'Bisnis Unit / Departemen' })).toBeVisible()
  await screenshot('administrasi')

  await page.getByRole('button', { name: 'Karyawan', exact: true }).click()
  await page.getByRole('button', { name: 'Tambah' }).click()
  const dialog = page.getByRole('dialog')
  const code = dialog.getByLabel('ID Karyawan')
  await code.fill('OPS-001')
  await expect(code).toHaveValue('OPS-001')
  await expect(code).not.toHaveAttribute('pattern', /ABS-/)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await nav.getByRole('link', { name: 'Laporan' }).click()
  await expect(page.getByRole('heading', { name: 'Laporan', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Terapkan filter' })).toBeVisible()
  await screenshot('laporan')

  await page.goto(origin + '#/pengaturan')
  const appSettings = page.getByRole('region', { name: 'Pengaturan Aplikasi' })
  await expect(appSettings.getByLabel('Mode persetujuan')).toHaveValue('parallel')
  await appSettings.getByLabel('Mode persetujuan').selectOption('sequential')
  await appSettings.getByRole('button', { name: 'Simpan pengaturan' }).click()
  await expect(page.getByText('Pengaturan aplikasi disimpan.')).toBeVisible()
  await appSettings.scrollIntoViewIfNeeded()
  await screenshot('pengaturan-aplikasi')

  await page.goto(origin + '#/persetujuan')
  await expect(page.getByRole('heading', { name: 'Akses terbatas' })).toBeVisible()
}

try {
  for (const [device, width, height] of dimensions) {
    for (const theme of ['light', 'dark']) {
      const contextOptions = {
        viewport: { width, height }, colorScheme: theme, isMobile: device === 'android', hasTouch: device === 'android',
        userAgent: device === 'android' ? 'Mozilla/5.0 (Linux; Android 15) Chrome/135.0.0.0 Mobile Safari/537.36' : undefined,
      }
      const context = await browser.newContext(contextOptions)
      const platform = device === 'android' ? 'android' : 'windows'
      const leaveService = phase3 || phase4 || superAdmin ? mockReviewService() : phase2 ? mockLeaveService() : undefined
      const notificationService = phase4 ? mockNotifications() : undefined
      await mock(context, platform, leaveService, notificationService)
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      const screenshot = (name, target = page) => verifyLayout(target, (superAdmin ? 't14-' : phase4 ? 'f4-' : phase3 ? 'f3-' : phase2 ? 'f2-' : 'f1-') + device + '-' + name + '-' + theme, width, height)

      if (superAdmin) {
        try {
          await verifySuperAdmin(page, screenshot)
          assert.deepEqual(errors, [])
          console.log('PASS ' + device + '/' + theme + ' T-14 staff identity, admin/report/settings access, reviewer denial, axe WCAG AA')
        } finally {
          await context.close()
          assert.equal(leaveService.cleanup(), 0)
          console.log('CLEANUP Playwright T-14 fixtures = 0')
        }
        continue
      }

      if (phase4) {
        try {
          await verifyNotifications({ page, origin, service: notificationService, screenshot, login })
          assert.deepEqual(errors, [])
          console.log('PASS ' + device + '/' + theme + ' T-12 in-app mock HTTP/WebSocket, axe WCAG AA, no horizontal overflow')
        } finally {
          await context.close()
          assert.equal(notificationService.cleanup() + leaveService.cleanup(), 0)
          console.log('CLEANUP Playwright notification fixtures = 0')
        }
        continue
      }

      if (phase3) {
        try {
          await verifyReviewFlows({ page, origin, service: leaveService, screenshot, login })
          assert.deepEqual(errors, [])
          console.log('PASS ' + device + '/' + theme + ' T-08 through T-11 mock HTTP, axe WCAG AA, no horizontal overflow')
        } finally {
          await context.close()
          assert.equal(leaveService.cleanup(), 0)
          console.log('CLEANUP Playwright review fixtures = 0')
        }
        continue
      }

      if (phase2) {
        const otherContext = await browser.newContext(contextOptions)
        await mock(otherContext, platform, leaveService)
        const observer = await otherContext.newPage()
        observer.on('pageerror', error => errors.push(error.message))
        try {
          await verifyLeaveFlows({ page, observer, origin, service: leaveService, screenshot, login, device })
          assert.deepEqual(errors, [])
          console.log('PASS ' + device + '/' + theme + ' · T-04, T-05, T-06, T-07 mock HTTP/WebSocket · axe WCAG AA · no horizontal overflow')
        } finally {
          await Promise.all([context.close(), otherContext.close()])
          leaveService.cleanup()
          assert.equal(leaveService.requests.size + leaveService.uploads.size, 0)
          console.log('CLEANUP Playwright request and attachment fixtures = 0')
        }
        continue
      }

      await page.goto(origin)
      await screenshot('beranda')
      await page.getByRole('button', { name: 'Cek sisa cuti' }).click()
      await expect(page.locator('.field-error')).toHaveCount(2)
      await expect(page.getByLabel('Nama lengkap')).toBeFocused()
      await page.getByLabel('Nama lengkap').fill('TEST-ABS-SALAH')
      await page.getByLabel('ID karyawan').fill('TEST-ABS-STAFF')
      await page.getByRole('button', { name: 'Cek sisa cuti' }).click()
      await expect(page.getByText('Nama lengkap dan ID karyawan tidak cocok.')).toBeVisible()
      await page.getByLabel('Nama lengkap').fill('TEST-ABS-STAFF')
      await page.getByRole('button', { name: 'Cek sisa cuti' }).click()
      await expect(page.getByRole('heading', { name: 'Verifikasi kode' })).toBeVisible()
      await screenshot('otp')
      await page.getByLabel('Kode verifikasi').fill('000000')
      await page.getByRole('button', { name: 'Verifikasi kode' }).click()
      await expect(page.getByText(/Kode salah, kedaluwarsa/)).toBeVisible()
      await page.getByLabel('Kode verifikasi').fill('123456')
      await page.getByRole('button', { name: 'Verifikasi kode' }).click()
      await expect(page.getByRole('heading', { name: 'Cuti Tahunan' })).toBeVisible()
      await expect(page.getByText('9 hari')).toBeVisible()

      await page.goto(origin + '#/masuk')
      await screenshot('masuk')
      await page.getByLabel('ID karyawan').fill('TEST-ABS-INACTIVE')
      await page.locator('input[name=password]').fill(passwordBefore)
      await page.getByRole('button', { name: 'Masuk', exact: true }).click()
      await expect(page.getByText('Akun Anda nonaktif. Hubungi HR untuk bantuan.')).toBeVisible()

      for (const [code, , , chain] of people) {
        await login(page, code)
        await expect(page.locator('.approval-list li')).toHaveText(chain)
        if (chain.length === 0) await expect(page.getByText('Info & catatan formalitas')).toBeVisible()
        if (code === 'STAFF') await screenshot('profil')
        await page.getByRole('link', { name: 'Pengaturan' }).click()
        await expect(page.getByRole('heading', { name: 'Perangkat Aktif' })).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Pengaturan Aplikasi' })).toHaveCount(code === 'HR' ? 1 : 0)
        if (code === 'HR') {
          await expect(page.getByLabel('Mode persetujuan')).toHaveValue('parallel')
          await screenshot('pengaturan')
          await page.getByLabel('Mode persetujuan').selectOption('sequential')
          await page.getByRole('switch', { name: 'OTP cek saldo publik' }).uncheck()
          await page.getByRole('button', { name: 'Simpan pengaturan' }).click()
          await expect(page.getByText('Pengaturan aplikasi disimpan.')).toBeVisible()
          await page.getByRole('heading', { name: 'Pengaturan Aplikasi' }).scrollIntoViewIfNeeded()
          await screenshot('pengaturan-hr')
          const windowsSwitch = page.getByRole('switch', { name: 'Desktop Windows' })
          await windowsSwitch.click()
          await expect(page.getByText('Preferensi notifikasi disimpan.')).toBeVisible()
          await expect(windowsSwitch).not.toBeChecked()
        }
        if (code === 'ADMIN') {
          await page.getByRole('button', { name: 'Ubah sandi', exact: true }).click()
          await page.getByLabel('Kata sandi saat ini').fill(passwordBefore)
          await page.locator('input[name=password]').fill(passwordAfter)
          await page.getByLabel('Ulangi kata sandi baru').fill(passwordBefore)
          await page.getByRole('button', { name: 'Simpan kata sandi' }).click()
          await expect(page.getByText('Ulangi kata sandi yang sama.')).toBeVisible()
          await page.getByLabel('Ulangi kata sandi baru').fill(passwordAfter)
          await page.getByRole('button', { name: 'Simpan kata sandi' }).click()
          await expect(page.getByText('Kata sandi diperbarui.')).toBeVisible()
          await page.getByRole('button', { name: 'Ubah sandi', exact: true }).click()
          await page.getByLabel('Kata sandi saat ini').fill(passwordAfter)
          await page.locator('input[name=password]').fill(passwordBefore)
          await page.getByLabel('Ulangi kata sandi baru').fill(passwordBefore)
          await page.getByRole('button', { name: 'Simpan kata sandi' }).click()
          await expect(page.getByRole('dialog')).toHaveCount(0)
          await page.locator('.device-row').filter({ hasText: 'Desktop kantor' }).getByRole('button').click()
          await page.getByRole('dialog').getByRole('button', { name: 'Keluarkan', exact: true }).click()
          await expect(page.getByText('Desktop kantor')).toHaveCount(0)
        }
        await page.getByRole('button', { name: 'Keluar', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Cek sisa cuti' })).toBeVisible()
      }

      await page.getByLabel('Nama lengkap').fill('TEST-ABS-STAFF')
      await page.getByLabel('ID karyawan').fill('TEST-ABS-STAFF')
      await page.getByRole('button', { name: 'Cek sisa cuti' }).click()
      await expect(page.getByRole('heading', { name: 'Cuti Tahunan' })).toBeVisible()
      await page.goto(origin + '#/lupa-kata-sandi')
      await page.getByLabel('ID karyawan').fill('TEST-ABS-STAFF')
      await page.getByLabel('Email terdaftar').fill('test-abs-staff@example.test')
      await page.getByRole('button', { name: 'Kirim kode' }).click()
      await page.getByLabel('Kode pemulihan').fill('123456')
      await page.getByRole('button', { name: 'Verifikasi kode' }).click()
      await page.locator('input[name=password]').fill(passwordAfter)
      await page.getByLabel('Ulangi kata sandi baru').fill(passwordAfter)
      await page.getByRole('button', { name: 'Simpan kata sandi' }).click()
      await expect(page.getByText('Kata sandi baru tersimpan. Silakan masuk.')).toBeVisible()
      await login(page, 'STAFF', passwordAfter)
      await page.goto(origin + '#/pengaturan')
      await page.getByText('Gelap', { exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await page.getByText('Ikuti sistem', { exact: true }).click()
      await page.emulateMedia({ colorScheme: 'light' })
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      assert.deepEqual(errors, [])
      console.log('PASS ' + device + '/' + theme + ' · T-01, T-02, T-03 mock · axe WCAG AA · no horizontal overflow')
      await context.close()
    }
  }
  console.log(verifiedScreenshots + ' PNG verified in ' + output)
} finally {
  await browser.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
