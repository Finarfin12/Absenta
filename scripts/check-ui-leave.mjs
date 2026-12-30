import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

const staffId = '10000000-0000-4000-8000-000000000001'
const adminId = '10000000-0000-4000-8000-000000000002'
const first = '2026-12-31'
const holiday = '2027-01-01'
const monday = '2027-01-04'
const tuesday = '2027-01-05'
const fixedTime = new Date('2026-12-30T04:00:00Z')
const unit = 'Unit Operasional'
const coworker = { name: 'Dewi Prasetya', unit, start: monday, end: monday, status: 'approved', duration: 'half_day_morning' }
const socketFilter = { event: 'UPDATE', schema: 'public', table: 'leave_calendar_revision' }

export function mockLeaveService(holidays = new Map([['new-year', {
  holiday_date: holiday, name: 'Tahun Baru', is_joint_leave: false, is_observance: false,
}]])) {
  let serial = 0
  let revision = 0
  const sockets = new Map()
  const blocked = new Set()
  const requests = new Map()
  const uploads = new Map()
  const calls = []

  function broadcast() {
    revision++
    for (const [ws, { topic, joinRef }] of sockets) {
      ws.send(JSON.stringify([joinRef,null,topic,'postgres_changes',{
        ids: [1], data: { schema: 'public', table: 'leave_calendar_revision', type: 'UPDATE',
          commit_timestamp: fixedTime.toISOString(), errors: null, columns: [{name:'id',type:'int4'},{name:'revision',type:'int8'}],
          record: { id: 1, revision }, old_record: { id: 1 } },
      }]))
    }
  }

  function routeSocket(ws, employee) {
    ws.onClose(() => sockets.delete(ws))
    ws.onMessage(message => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(message)
      const reply = (response = {}, status = 'ok') => ws.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status,response}]))
      if (event === 'phx_join') {
        const changes = payload.config.postgres_changes
        if (changes.every(change => change.table === 'notifications')) {
          reply({ postgres_changes: changes.map((change,index) => ({ ...change, id: index + 2 })) })
          return
        }
        assert.deepEqual(changes, [socketFilter])
        assert.equal(payload.config.postgres_changes_options.wait, true)
        if (blocked.has(employee)) { reply({ reason: 'Test connection unavailable' }, 'error'); return }
        sockets.set(ws, { topic, joinRef, employee })
        reply({ postgres_changes: [{ ...socketFilter, id: 1 }] })
      } else if (event === 'phx_leave') {
        sockets.delete(ws)
        reply()
      } else if (event === 'heartbeat') reply()
    })
  }

  function workdays(start, end, duration) {
    const allocation = {}
    for (let value = new Date(start + 'T00:00:00Z'); value.toISOString().slice(0,10) <= end; value.setUTCDate(value.getUTCDate()+1)) {
      const date = value.toISOString().slice(0,10)
      if ([0,6].includes(value.getUTCDay()) || [...holidays.values()].some(day => day.holiday_date === date && !day.is_observance)) continue
      const year = value.getUTCFullYear()
      allocation[year] = (allocation[year] ?? 0) + (duration === 'full_day' ? 1 : 0.5)
    }
    return allocation
  }

  function route({ pathname, url, body, send, person, request, route }) {
    const actor = person[0] === 'ADMIN' ? adminId : staffId
    const own = [...requests.values()].filter(row => row.employee_id === actor)
    const available = year => 12 - own.filter(row => ['pending','approved','cancel_requested'].includes(row.status))
      .reduce((sum, row) => sum + (row.allocation[year] ?? 0), 0)

    if (pathname.endsWith('/fn_leave_calendar')) {
      let events = [{ ...coworker, mine: false }]
      for (const row of requests.values()) {
        if (!['approved','pending','cancel_requested'].includes(row.status)) continue
        const mine = row.employee_id === actor
        events.push({ name: row.full_name, unit, mine, start: row.start_date, end: row.end_date,
          duration: row.duration_type, status: row.status === 'pending' ? 'pending' : 'approved' })
      }
      if (body.p_scope === 'mine') events = events.filter(row => row.mine)
      return send({ leaves: events.filter(row => row.start <= body.p_end && row.end >= body.p_start),
        holidays: [...holidays.values()].filter(day => body.p_start <= day.holiday_date && body.p_end >= day.holiday_date)
          .map(day => ({ date: day.holiday_date, name: day.name, joint: day.is_joint_leave, is_observance: day.is_observance })) })
    }
    if (pathname.endsWith('/fn_preview_leave')) {
      const { p_start: start, p_end: end, p_duration: duration, p_request: id } = body
      const allocation = workdays(start, end, duration)
      const years = Object.entries(allocation).map(([year, days]) => ({ year: Number(year), days,
        available: available(Number(year)) + (requests.get(id)?.allocation?.[year] ?? 0) }))
      if (!years.length) return send({ code: '22023', message: 'Pilih rentang dengan minimal satu hari kerja.' }, 400)
      return send({ years, conflicts: start <= monday && end >= monday && duration !== 'half_day_afternoon' ? [coworker.name] : [] })
    }
    if (pathname.endsWith('/fn_submit_leave') || pathname.endsWith('/fn_update_leave')) {
      calls.push({ pathname, body })
      if (body.p_attachment_path) assert.ok(uploads.has(body.p_attachment_path))
      const old = requests.get(body.p_request)
      const id = old?.id ?? '81000000-0000-4000-8000-' + String(++serial).padStart(12,'0')
      const allocation = workdays(body.p_start, body.p_end, body.p_duration)
      const days = Object.values(allocation).reduce((total, count) => total + count, 0)
      const executive = ['hr','gm'].includes(person[1])
      requests.set(id, {
        id, employee_id: actor, full_name: 'TEST-ABS-' + person[0], request_code: 'CT-TEST-' + serial, start_date: body.p_start, end_date: body.p_end,
        duration_type: body.p_duration, working_days: days, reason: body.p_reason, attachment_path: body.p_attachment_path, cancel_reason: null,
        status: executive ? 'approved' : 'pending', updated_at: fixedTime.toISOString(), created_at: fixedTime.toISOString(), allocation,
        leave_approvals: executive ? [] : ['pm','hr','gm'].map((approver_role,i) => ({ approver_role, sequence_order:i+1, status:'pending', acted_at:null,note:null })),
      })
      broadcast()
      return send(id)
    }
    if (pathname.endsWith('/fn_request_leave_cancellation')) {
      const row = requests.get(body.p_request)
      row.status = row.status === 'approved' ? 'cancel_requested' : 'cancelled'
      row.cancel_reason = body.p_reason
      broadcast()
      return send(row.status)
    }
    if (pathname.endsWith('/leave_requests')) {
      const id = url.searchParams.get('id')?.slice(3)
      return send(id ? own.filter(row => row.id === id) : own)
    }
    if (pathname.endsWith('/fn_leave_balance')) {
      const pending = own.filter(row => row.status === 'pending').reduce((sum,row) => sum + (row.allocation[body.p_year] ?? 0),0)
      return send({ quota: 12, used: 1, pending, available: 11 - pending })
    }
    if (pathname.endsWith('/leave_balance_ledger')) {
      return send([
        { id: 2, entry_type: 'leave_deduction', delta_days: -1, balance_after: 11, description: 'Cuti Tahunan', created_at: fixedTime.toISOString() },
        { id: 1, entry_type: 'annual_quota', delta_days: 12, balance_after: 12, description: 'Kuota tahunan', created_at: fixedTime.toISOString() },
      ])
    }
    if (pathname === '/storage/v1/object/leave-attachments' && request.method() === 'DELETE') {
      for (const path of body.prefixes) uploads.delete(path)
      return send([])
    }
    if (pathname.startsWith('/storage/v1/object/leave-attachments/')) {
      const path = pathname.split('/').slice(5).join('/')
      assert.match(path, new RegExp('^' + actor + '/[0-9a-f-]{36}\\.pdf$'))
      uploads.set(path, true)
      return send({ Key: 'leave-attachments/' + path })
    }
    if (pathname.startsWith('/storage/v1/object/authenticated/leave-attachments/')) {
      const path = pathname.split('/').slice(6).join('/')
      assert.ok(uploads.has(path))
      return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF' })
    }
  }

  return {
    route, routeSocket, requests, uploads, calls, broadcast,
    disconnect(employee) {
      blocked.add(employee)
      for (const [ws, socket] of sockets) if (socket.employee === employee) {
        sockets.delete(ws)
        void ws.close({ code: 1011, reason: 'Test interruption' })
      }
    },
    reconnect(employee) { blocked.delete(employee) },
    approve(id) { requests.get(id).status = 'approved'; broadcast() },
    finishCancellation(id) { requests.get(id).status = 'cancelled'; broadcast() },
    cleanup() { requests.clear(); uploads.clear() },
  }
}

export async function verifyLeaveFlows({ page, observer, origin, service, screenshot, login, device }) {
  await page.clock.setFixedTime(fixedTime)
  await observer.clock.setFixedTime(fixedTime)
  await login(page, 'STAFF', undefined, false)
  await login(observer, 'ADMIN', undefined, false)
  await expect(page.getByText('Langsung')).toBeVisible()
  await expect(observer.getByText('Langsung')).toBeVisible()

  const january = async target => {
    await target.getByRole('button', { name: 'Bulan berikutnya' }).click()
    await expect(target.getByRole('heading', { name: 'Januari 2027' })).toBeVisible()
  }
  const selectMonday = target => target.getByRole('button', { name: /^Senin, 4 Januari 2027/ }).click()
  await january(page)
  await selectMonday(page)
  await expect(page.locator('.agenda-list').getByText(coworker.name)).toBeVisible()
  await expect(page.getByText('Disetujui · ½ hari', { exact: true })).toBeVisible()
  await screenshot('kalender')
  await page.getByRole('button', { name: /^Jumat, 1 Januari 2027/ }).click()
  await expect(page.locator('.agenda-list').getByText('Tahun Baru')).toBeVisible()
  await page.getByLabel('Cakupan kalender').selectOption('mine')
  await selectMonday(page)
  await expect(page.locator('.agenda-list').getByText(coworker.name)).toHaveCount(0)
  await page.getByLabel('Cakupan kalender').selectOption('unit')
  await expect(page.locator('.agenda-list').getByText(coworker.name)).toBeVisible()
  await january(observer)
  await selectMonday(observer)
  const agenda = observer.locator('.agenda-list')
  await expect(agenda.getByText('TEST-ABS-STAFF')).toHaveCount(0)

  await page.getByRole('link', { name: 'Ajukan cuti' }).click()
  const save = page.getByRole('button', { name: 'Kirim pengajuan' })
  await save.click()
  await expect(page.getByText('Pilih tanggal mulai.')).toBeVisible()
  await expect(page.getByText('Isi alasan cuti.')).toBeVisible()
  await page.getByLabel('Tanggal mulai').fill('2026-12-29')
  await expect(page.getByText('Tanggal mulai sudah lewat.')).toBeVisible()
  await page.getByLabel('Tanggal mulai').fill(monday)
  await page.getByLabel('Tanggal selesai').fill(first)
  await expect(page.getByText('Tanggal selesai harus sama dengan atau setelah tanggal mulai.')).toBeVisible()
  await page.getByLabel('Tanggal mulai').fill(first)
  await page.getByLabel('Tanggal selesai').fill('2027-02-01')
  await expect(page.getByText('Estimasi sisa saldo 2027')).toBeVisible()
  await save.click()
  await expect(page.getByText('Saldo cuti tahunan tidak mencukupi.')).toBeVisible()
  await page.getByLabel('Tanggal selesai').fill(tuesday)
  await page.getByLabel('Alasan', { exact: false }).fill('Keperluan keluarga yang bersifat pribadi')
  await expect(page.getByText('3 hari', { exact: true })).toBeVisible()
  await expect(page.getByText('Jadwal beririsan')).toBeVisible()
  await screenshot('pengajuan')
  await save.click()
  await expect(page.getByRole('heading', { name: 'Detail Pengajuan' })).toBeVisible()
  assert.equal(service.calls[0].body.p_attachment_path, null)
  const id = [...service.requests.keys()][0]
  await expect(page.getByText('PM Unit', { exact: true })).toBeVisible()
  await expect(agenda.getByText('TEST-ABS-STAFF')).toBeVisible()
  await expect(agenda.getByText('Menunggu', { exact: true })).toBeVisible()
  await expect(observer.getByText('Keperluan keluarga yang bersifat pribadi')).toHaveCount(0)
  await screenshot('detail')
  await page.getByRole('navigation', { name: 'Navigasi cuti' }).getByRole('link', { name: 'Cuti saya' }).click()
  await page.getByRole('link', { name: /CT-TEST-1/ }).click()
  await expect(page.getByRole('heading', { name: 'Detail Pengajuan' })).toBeVisible()

  await page.getByRole('link', { name: 'Ubah pengajuan' }).click()
  await page.getByRole('radio', { name: 'Setengah hari' }).check()
  await page.getByLabel('Tanggal cuti').fill('2027-01-02')
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByText('Pilih tanggal hari kerja.')).toBeVisible()
  await page.getByLabel('Tanggal cuti').fill(holiday)
  await expect(page.getByText('Ringkasan belum tersedia.')).toBeVisible()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByText('Pilih rentang dengan minimal satu hari kerja.')).toBeVisible()
  await page.getByLabel('Tanggal cuti').fill(monday)
  await page.getByLabel(/^Sesi/).selectOption('half_day_afternoon')
  await page.getByLabel('Lampiran', { exact: true }).setInputFiles({ name: 'bukti.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n%%EOF') })
  await expect(page.getByText('0,5 hari', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Simpan perubahan' }).click()
  await expect(page.getByRole('heading', { name: 'Detail Pengajuan' })).toBeVisible()
  await expect(page.getByText('Setengah hari · Sesi siang · 0,5 hari')).toBeVisible()
  await expect(agenda.getByText('Menunggu · ½ hari', { exact: true })).toBeVisible()
  const attachment = service.requests.get(id).attachment_path
  assert.ok(service.uploads.has(attachment))
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Unduh lampiran' }).click()])
  assert.equal(download.suggestedFilename(), 'lampiran-cuti.pdf')

  await page.getByRole('link', { name: 'Riwayat saldo' }).click()
  await page.getByLabel('Tahun', { exact: true }).fill('2027')
  await page.getByRole('button', { name: 'Tampilkan' }).click()
  await expect(page.getByRole('heading', { name: 'Mutasi saldo 2027' })).toBeVisible()
  await expect(page.locator('.ledger-balances').getByText('10,5 hari')).toBeVisible()
  await expect(page.getByText('−1 hari', { exact: true })).toBeVisible()
  await screenshot('saldo')

  service.disconnect('ADMIN')
  await expect(observer.getByRole('alert')).toContainText('Koneksi realtime terputus.')
  await screenshot('koneksi-terputus', observer)
  service.approve(id)
  await expect(agenda.getByText('Menunggu · ½ hari', { exact: true })).toBeVisible()
  service.reconnect('ADMIN')
  await observer.getByRole('button', { name: 'Muat ulang' }).click()
  await expect(observer.getByText('Langsung')).toBeVisible()
  await expect(agenda.getByText('Menunggu · ½ hari', { exact: true })).toHaveCount(0)
  await expect(agenda.getByText('Disetujui · ½ hari', { exact: true })).toHaveCount(2)

  await page.goto(origin + '#/cuti-saya/' + id)
  await page.getByRole('button', { name: 'Ajukan pembatalan' }).click()
  let dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Ajukan pembatalan' }).click()
  await expect(dialog.getByText('Isi alasan pembatalan.')).toBeVisible()
  await dialog.getByLabel('Alasan pembatalan').fill('Jadwal keluarga berubah')
  await dialog.getByRole('button', { name: 'Ajukan pembatalan' }).click()
  await expect(page.getByText('Pembatalan diajukan ke HR.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Linimasa pengajuan' })
    .getByText('Menunggu pembatalan', { exact: true })).toBeVisible()
  service.finishCancellation(id)
  await expect(agenda.getByText('TEST-ABS-STAFF')).toHaveCount(0)

  await page.goto(origin + '#/ajukan-cuti')
  await page.getByLabel('Tanggal mulai').fill(first)
  await page.getByLabel('Tanggal selesai').fill(tuesday)
  await page.getByLabel('Alasan', { exact: false }).fill('Pengajuan kedua untuk uji batal')
  await save.click()
  await expect(page.getByRole('heading', { name: 'Detail Pengajuan' })).toBeVisible()
  await page.getByRole('button', { name: 'Batalkan pengajuan' }).click()
  dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Batalkan pengajuan' }).click()
  await expect(page.getByText('Pengajuan dibatalkan.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ubah pengajuan' })).toHaveCount(0)

  if (device === 'desktop') {
    await page.goto(origin + '#/pengaturan')
    await page.getByRole('button', { name: 'Keluar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Cek sisa cuti' })).toBeVisible()
    await login(page, 'HR', undefined, false)
    await page.getByRole('link', { name: 'Ajukan cuti' }).click()
    await page.getByRole('radio', { name: 'Setengah hari' }).check()
    await page.getByLabel('Tanggal cuti').fill(monday)
    await page.getByLabel('Alasan', { exact: false }).fill('Uji pengajuan eksekutif')
    await save.click()
    await expect(page.getByText('Pengajuan eksekutif', { exact: true })).toBeVisible()
    assert.equal([...service.requests.values()].at(-1).status, 'approved')
  }
}
