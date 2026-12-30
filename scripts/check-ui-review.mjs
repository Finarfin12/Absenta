import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { parse } from 'csv-parse/sync'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readSheet } from 'read-excel-file/node'

const regular = '81000000-0000-4000-8000-000000000001'
const admin = '81000000-0000-4000-8000-000000000002'
const cancellation = '81000000-0000-4000-8000-000000000003'
const unit = '31000000-0000-4000-8000-000000000001'
const otherUnit = '31000000-0000-4000-8000-000000000002'
const job = '41000000-0000-4000-8000-000000000001'
const pm = '10000000-0000-4000-8000-000000000004'
const pm2 = '10000000-0000-4000-8000-000000000007'
const first = '2027-01-04'
const last = '2027-01-08'

export function mockReviewService({ holidays = new Map(), onHolidayChange = () => {} } = {}) {
  const units = new Map([[unit, { id: unit, name: 'Operasional', is_active: true, pm_employee_id: pm }],
    [otherUnit, { id: otherUnit, name: 'Distribusi', is_active: true, pm_employee_id: pm2 }]])
  const jobs = new Map([[job, { id: job, name: 'Operasional', is_active: true, requires_am_approval: false }]])
  const workers = new Map([['Staf Contoh','staff','10000000-0000-4000-8000-000000000001'],['PM Unit','pm',pm],['PM Pengganti','pm',pm2]]
    .map(([full_name,role,id], i) => [id,{ id, full_name, role, employee_code: 'TEST-ABS-' + i, email: 'test-abs-' + i + '@example.test',
      job_title_id: job, business_unit_id: unit, assigned_am_id: null, is_active: true }]))
  const delegations = new Map()
  const ledger = new Map()
  const requests = new Map()
  const calls = []
  for (const [id, employee_name, request_code, working_days, roles, status, unit_name] of [
    [regular,'Dewi Putri','CT-2027-101',3,['pm','hr','gm'],'pending','Operasional'],
    [admin,'André Saputra','CT-2027-102',0.5,['am','pm','hr','gm'],'pending','Operasional'],
    [cancellation,'Bima Prasetya','CT-2027-103',1,['pm','hr','gm'],'cancel_requested','Distribusi'],
  ]) {
    requests.set(id, { id, employee_name, request_code, working_days, unit_name, start_date: id === admin ? '2027-01-07' : first,
      end_date: id === admin ? '2027-01-07' : id === regular ? '2027-01-06' : first,
      duration_type: working_days === 0.5 ? 'half_day_morning' : 'full_day', status,
      reason: 'Keperluan keluarga', cancel_reason: status === 'cancel_requested' ? 'Jadwal berubah' : null, attachment_path: null,
      approvals: roles.map(role => ({ id: id + '-' + role, role, status: 'pending', assigned_name: { pm:'Raka Mahendra', am:'Nadia Pranata', hr:'Sinta Lestari', gm:'Dimas Hadi' }[role],
        acted_name: null, acted_at: null, note: null, action_type: null })) })
  }
  function route({ pathname, url, request, body, send, person }) {
    const name = pathname.split('/').pop()
    const role = person[1]
    if (name === 'fn_review_workspace') {
      const rows = [...requests.values()].filter(row => {
        if (role === 'am' && row.id !== admin) return false
        return body.p_request ? body.p_request === row.id : row.status === (body.p_cancellations ? 'cancel_requested' : 'pending')
      }).map(row => ({ ...row, approvals: row.approvals.map(approval => ({
        ...approval, can_decide: row.status === 'pending' && approval.status === 'pending' && (approval.role === role || (role === 'pm' && approval.role === 'pm')),
        on_leave: approval.status === 'pending' && approval.role === 'pm' && row.id === admin && ['hr','gm'].includes(role),
        can_override: approval.status === 'pending' && approval.role === 'pm' && row.id === admin && ['hr','gm'].includes(role),
        delegated: person[0] === 'PM2' && row.id === regular && approval.role === 'pm' && delegations.size > 0 && approval.status === 'pending',
      })) }))
      return send(rows)
    }
    if (name === 'fn_decide_leave') {
      const row = [...requests.values()].find(row => row.approvals.some(item => item.id === body.p_approval))
      const approval = row.approvals.find(item => item.id === body.p_approval)
      calls.push({ name, body })
      Object.assign(approval, { status: body.p_decision, note: body.p_note, acted_at: '2027-01-04T04:00:00Z',
        acted_name: person[0] === 'PM2' ? 'PM Pengganti' : person[0],
        action_type: body.p_override ? role + '_override' : person[0] === 'PM2' ? 'delegated' : 'normal' })
      if (body.p_decision === 'rejected') row.status = 'rejected'
      return send(row.status)
    }
    if (name === 'fn_decide_leave_cancellation') {
      calls.push({ name, body })
      const row = requests.get(body.p_request)
      row.status = body.p_approve ? 'cancelled' : 'approved'
      return send(row.status)
    }
    if (name === 'fn_gm_leave_summary') return send({ pending: 2, on_leave_today: 1, approved_days_this_month: 4 })
    if (name === 'fn_delegation_workspace') return send({
      candidates: [{ id: pm2, full_name: 'PM Pengganti' }], delegations: [...delegations.values()],
    })
    if (name === 'fn_set_delegation') {
      const id = randomUUID()
      delegations.set(id,{ id, full_name: 'PM Pengganti', start_date: body.p_start, end_date: body.p_end, note: body.p_note,
        active_now: true, eligible: true })
      return send(id)
    }
    if (name === 'approver_delegations') {
      const id = url.searchParams.get('id').slice(3)
      assert.equal(delegations.delete(id),true)
      return send({ id })
    }
    if (name === 'fn_hr_leave_report') {
      calls.push({ name, body })
      const rows = [
        { request_code: 'CT-2027-101', employee_name: 'Dewi Putri', unit_name: 'Operasional',
          start_date: first, end_date: '2027-01-06', working_days: 3, status: 'approved' },
        { request_code: 'CT-2027-102', employee_name: 'André Saputra', unit_name: 'Operasional',
          start_date: '2027-01-07', end_date: '2027-01-07', working_days: 0.5, status: 'approved' },
      ].filter(row => row.start_date >= body.p_start && row.start_date <= body.p_end &&
        (!body.p_unit || body.p_unit === unit) && (!body.p_status || row.status === body.p_status))
      return send({ rows, count: rows.length, days: rows.reduce((sum,row) => sum + row.working_days,0) })
    }
    if (name === 'fn_record_balance') {
      ledger.set(body.p_employee,{ id: 1, description: body.p_description, delta_days: body.p_delta, balance_after: 12 + body.p_delta,
        entry_type: 'hr_adjustment', created_at: '2027-01-04T04:00:00Z' })
      return send(null)
    }
    if (name === 'leave_balance_ledger') return send([...ledger.values()])
    if (name === 'fn_record_manual_leave') {
      calls.push({ name, body })
      return send(body.p_id)
    }
    const table = { business_units: units, job_titles: jobs, holidays, employees: workers }[name]
    if (!table || (name === 'employees' && url.searchParams.has('auth_user_id'))) return
    if (request.method() === 'GET') return send([...table.values()])
    if (request.method() === 'POST') {
      const id = randomUUID()
      table.set(id,{ ...body,id })
      if (name === 'holidays') onHolidayChange()
      return send({ id },201)
    }
    const id = url.searchParams.get('id').slice(3)
    if (request.method() === 'PATCH') table.set(id,{ ...table.get(id),...body,id })
    if (request.method() === 'DELETE') assert.equal(table.delete(id),true)
    if (name === 'holidays') onHolidayChange()
    return send({ id })
  }
  function cleanup() {
    const tables = [units,jobs,workers,holidays,delegations,ledger,requests]
    tables.forEach(table => table.clear())
    calls.length = 0
    return tables.reduce((total,table) => total + table.size,0)
  }
  return { route, routeSocket: socket => socket.close(), cleanup, calls }
}

async function checkDownloads(page) {
  for (const [label, extension] of [['Excel','xlsx'],['CSV','csv'],['PDF','pdf']]) {
    const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{ name:'Unduh ' + label }).click()])
    assert.equal(download.suggestedFilename(),'absenta-laporan-' + first + '-' + last + '.' + extension)
    const file = await readFile(await download.path())
    if (extension === 'pdf') {
      const task = getDocument({ data: new Uint8Array(file), useSystemFonts:true })
      try {
        const pdf = await task.promise
        const content = await (await pdf.getPage(1)).getTextContent()
        const cells = content.items.map(item => item.str)
        assert.deepEqual(cells.filter(cell => /^CT-2027-/.test(cell)),['CT-2027-101','CT-2027-102'])
        assert.equal(cells.filter(cell => cell === '3' || cell === '0.5').reduce((sum,cell) => sum + Number(cell),0),3.5)
        assert.match(cells.join(' '),/Total pengajuan: 2\s+Total hari kerja: 3.5/)
        assert.ok(cells.includes('André Saputra'))
      } finally { await task.destroy() }
    } else {
      const rows = extension === 'csv' ? parse(file,{ bom:true }) : await readSheet(file,'Laporan cuti')
      assert.deepEqual(rows.slice(1,3).map(row => row[0]),['CT-2027-101','CT-2027-102'])
      assert.equal(rows[2][1],'André Saputra')
      assert.equal(rows.slice(1,3).reduce((sum,row) => sum + Number(row[5]),0),3.5)
      assert.equal(rows[3][1],'2 pengajuan')
      assert.equal(Number(rows[3][5]),3.5)
    }
  }
}

export async function verifyReviewFlows({ page, origin, service, screenshot, login }) {
  const open = hash => page.goto(origin + hash)
  const button = (name, container = page) => container.getByRole('button',{ name, exact:true })
  const heading = (name, container = page) => container.getByRole('heading',{ name, exact:true })
  const dialog = () => page.getByRole('dialog')
  const fillDate = (name, value, container = page) => container.getByLabel(name).fill(value)
  await login(page,'PM')
  await expect(heading('Delegasi persetujuan')).toBeVisible()
  await button('Tambah delegasi').click()
  await dialog().getByLabel('Penyetuju pengganti').selectOption(pm2)
  const localDay = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date())
  await fillDate('Tanggal mulai',localDay,dialog())
  await fillDate('Tanggal selesai',localDay,dialog())
  await dialog().getByLabel('Catatan').fill('Pengganti saat cuti')
  await screenshot('delegasi-form')
  await button('Simpan',dialog()).click()
  await expect(page.getByText('Pengganti saat cuti')).toBeVisible()
  await heading('Delegasi persetujuan').scrollIntoViewIfNeeded()
  await screenshot('delegasi')

  await login(page,'PM2',undefined,false)
  await open('#/persetujuan')
  const delegated = page.getByRole('link',{name:/Dewi Putri/})
  await expect(delegated.getByText('Delegasi',{exact:true})).toBeVisible()
  await screenshot('antrean-pm')
  await delegated.click()
  await expect(page.locator('.review-timeline li')).toHaveCount(3)
  await button('Setujui').click()
  await dialog().getByLabel('Catatan').fill('Cuti disetujui')
  const save = button('Simpan keputusan',dialog())
  await save.evaluate(element => { element.click(); element.click() })
  await expect(page.getByText('PM Pengganti atas nama Raka Mahendra')).toBeVisible()
  assert.equal(service.calls.filter(call => call.name === 'fn_decide_leave').length,1)
  await heading('Linimasa persetujuan').evaluate(element => element.scrollIntoView({ block: 'start' }))
  await screenshot('linimasa-non-admin')

  await login(page,'PM')
  await button('Akhiri delegasi').click()
  await button('Akhiri delegasi',dialog()).click()
  await expect(page.getByText('Delegasi diakhiri.')).toBeVisible()

  await login(page,'AM',undefined,false)
  await open('#/persetujuan')
  await expect(page.getByRole('link',{name:/André Saputra/})).toBeVisible()
  await expect(page.getByRole('link',{name:/Dewi Putri/})).toHaveCount(0)
  await page.getByRole('link',{name:/André Saputra/}).click()
  await expect(page.locator('.review-timeline li')).toHaveCount(4)
  await heading('Linimasa persetujuan').evaluate(element => element.scrollIntoView({ block: 'start' }))
  await screenshot('linimasa-admin')
  await button('Tolak').click()
  await button('Simpan keputusan',dialog()).click()
  await expect(dialog().getByText('Isi alasan keputusan.')).toBeVisible()
  assert.equal(service.calls.filter(call => call.name === 'fn_decide_leave').length,1)
  await screenshot('tolak-inline')
  await button('Tutup dialog',dialog()).click()

  await login(page,'GM',undefined,false)
  await open('#/persetujuan')
  await expect(heading('Ringkasan cuti')).toBeVisible()
  await expect(page.getByText('PM sedang cuti')).toBeVisible()
  await screenshot('ringkasan-gm')

  await login(page,'HR',undefined,false)
  await open('#/persetujuan/' + admin)
  await button('Ambil alih keputusan').click()
  await button('Simpan keputusan',dialog()).click()
  await expect(dialog().getByText('Isi alasan keputusan.')).toBeVisible()
  await dialog().getByLabel('Alasan ambil alih').fill('PM sedang cuti dan jadwal mendesak')
  await screenshot('override-hr')
  await button('Simpan keputusan',dialog()).click()
  await expect(page.getByText('HR mengambil alih keputusan')).toBeVisible()
  assert.equal(service.calls.at(-1).body.p_override,true)

  await open('#/pembatalan')
  await page.getByRole('link',{name:/Bima Prasetya/}).click()
  await expect(page.getByText('Jadwal berubah')).toBeVisible()
  await button('Setujui pembatalan').click()
  await screenshot('pembatalan-hr')
  await button('Simpan keputusan',dialog()).click()
  await expect(page.getByText('Belum ada pengajuan dalam antrean.')).toBeVisible()

  await open('#/administrasi')
  await expect(heading('Bisnis Unit / Departemen')).toBeVisible()
  await screenshot('administrasi-hr')
  await button('Tambah').click()
  await dialog().getByLabel('Nama').fill('Unit Uji')
  await dialog().getByLabel('PM Unit').selectOption(pm2)
  await button('Simpan',dialog()).click()
  await expect(page.getByText('Unit Uji',{exact:true})).toBeVisible()
  await button('Jabatan').click()
  await button('Tambah').click()
  await dialog().getByLabel('Nama').fill('Admin Uji')
  await dialog().getByLabel('Butuh persetujuan AM').check()
  await button('Simpan',dialog()).click()
  await expect(page.getByText('Admin Uji',{exact:true})).toBeVisible()
  await button('Karyawan').click()
  await button('Tambah').click()
  await expect(dialog().locator('form')).toHaveAttribute('autocomplete','off')
  await expect(dialog().getByLabel('Email kerja')).toHaveAttribute('autocomplete','off')
  await screenshot('tambah-karyawan')
  await dialog().getByLabel('Nama lengkap').fill('Karyawan Uji')
  await dialog().getByLabel('ID Karyawan').fill('TEST-ABS-NEW')
  await dialog().getByLabel('Email kerja').fill('test-abs-new@example.test')
  await dialog().getByLabel('Bisnis Unit').selectOption({ label:'Unit Uji' })
  await dialog().getByLabel('Jabatan').selectOption({ label:'Admin Uji' })
  await button('Simpan',dialog()).click()
  await expect(page.getByText('Karyawan Uji',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Ubah Karyawan Uji'}).click()
  await dialog().getByLabel('Aktif').uncheck()
  await button('Simpan',dialog()).click()
  await expect(page.getByText(/TEST-ABS-NEW.*Nonaktif/)).toBeVisible()
  await button('Kalender Libur').click()
  await button('Tambah').click()
  await dialog().getByLabel('Nama').fill('Libur Uji')
  await fillDate('Tanggal',last,dialog())
  await dialog().getByLabel('Jenis hari').selectOption('joint')
  await button('Simpan',dialog()).click()
  await expect(page.getByText(/Cuti bersama/)).toBeVisible()
  await page.getByRole('button',{name:'Hapus Libur Uji'}).click()
  await button('Hapus entri kalender',dialog()).click()
  await expect(page.getByText('Hari libur dihapus.')).toBeVisible()
  await button('Catat Manual').click()
  await page.getByLabel('Karyawan').selectOption({ label:'Staf Contoh · TEST-ABS-0' })
  await fillDate('Tanggal mulai',first)
  await fillDate('Tanggal selesai',first)
  await page.getByLabel('Catatan').fill('Cuti tercatat oleh HR')
  await button('Catat cuti').click()
  await expect(page.getByText('Cuti tahunan tercatat.')).toBeVisible()
  await button('Sesuaikan Saldo').click()
  await page.getByLabel('Karyawan').selectOption({ label:'Staf Contoh · TEST-ABS-0' })
  await page.getByLabel('Perubahan saldo').fill('-0.5')
  await page.getByLabel('Alasan penyesuaian').fill('Koreksi saldo awal')
  await button('Simpan penyesuaian').click()
  await expect(page.getByText('Koreksi saldo awal')).toBeVisible()
  await heading('Buku Besar Saldo').scrollIntoViewIfNeeded()
  await screenshot('buku-besar')

  await open('#/laporan')
  await expect(heading('Pratinjau laporan')).toBeVisible()
  await fillDate('Tanggal mulai',first)
  await fillDate('Tanggal selesai',last)
  await page.getByLabel('Bisnis Unit').selectOption(unit)
  await page.getByLabel('Status').selectOption('approved')
  await button('Terapkan filter').click()
  await expect(page.getByRole('cell',{name:'CT-2027-101'})).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(3)
  assert.equal(service.calls.at(-1).body.p_unit,unit)
  await screenshot('filter-laporan-hr')
  await heading('Pratinjau laporan').evaluate(element => element.scrollIntoView({ block: 'start' }))
  await screenshot('laporan-hr')
  await checkDownloads(page)
  console.log('EXPORT Excel, CSV, PDF: each 2 rows, 3.5 working days, matching request codes and text')
}
