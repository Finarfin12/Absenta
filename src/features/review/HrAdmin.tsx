import { useEffect, useRef, useState } from 'react'
import { Button, Card, Modal } from '../../components/ui'
import { roleLabel, supabase } from '../../lib/account'
import {
  buildEmployeeExcelTemplateBlob,
  buildEmployeesExcelBlob,
  parseEmployeeExcelFile,
  type EmployeeExcelParseResult,
} from '../../lib/employeeExcel'
import { holidayCategory, holidayLabels } from '../../lib/holiday'
import { defaultSyncYear, formatSyncSummary, SYNC_YEAR_OPTIONS, syncNationalHolidays } from '../../lib/holidaySync'
import type { LedgerEntry } from '../../lib/leave-api'
import { durationLabels, formatDay, formatDays, formatTime, LoadState, today, useLoad } from '../leave/shared'
import { listHolidays, listJobs, listUnits, listWorkers, read, rpc, type Holiday, type Job, type Unit, type Worker } from './api'
import { downloadBlob } from './download'
import { CheckField, formValue, FormInput, FormTextArea, SaveForm, SelectField, useMutation } from './fields'
import { HolidayAnnouncementPanel } from '../notifications/HolidayAnnouncementPanel'

const masters = {
  business_units: 'Bisnis Unit / Departemen', job_titles: 'Jabatan', employees: 'Karyawan', holidays: 'Kalender Libur',
}
type Master = keyof typeof masters
type MasterRow = Unit | Job | Worker | Holiday
type Section = Master | 'manual' | 'balance'
type Data = { units: Unit[]; jobs: Job[]; workers: Worker[]; holidays: Holiday[] }

export function matchesWorkerSearch(worker: Worker, data: Pick<Data, 'units' | 'jobs'>, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const jobName = data.jobs.find(item => item.id === worker.job_title_id)?.name ?? ''
  const unitName = data.units.find(item => item.id === worker.business_unit_id)?.name ?? ''
  const haystack = [
    worker.full_name,
    worker.employee_code,
    jobName,
    unitName,
    worker.role,
    roleLabel[worker.role] ?? '',
  ].join(' ').toLowerCase()
  return haystack.includes(needle)
}

export function HrAdmin({ canManageAdmin }: { canManageAdmin: boolean }) {
  const [section, setSection] = useState<Section>('business_units')
  const [notice, setNotice] = useState('')
  const { data, error, reload } = useLoad('hr-admin-data', async signal => {
    const [units, jobs, workers, holidays] = await Promise.all([listUnits(signal), listJobs(signal), listWorkers(signal), listHolidays(signal)])
    return { units, jobs, workers, holidays }
  })
  const isMaster = Object.hasOwn(masters, section)
  return <>
    <div className="leave-heading"><h1>Administrasi</h1></div>
    <nav className="review-admin-nav" aria-label="Menu administrasi">
      {Object.entries({ ...masters, manual: 'Catat Manual', balance: 'Sesuaikan Saldo' }).map(([id, label]) =>
        <Button key={id} variant="secondary" aria-pressed={id === section} onClick={() => { setSection(id as Section); setNotice('') }}>{label}</Button>)}
      <a className="button button-secondary" href="#/pembatalan">Permintaan Pembatalan</a>
    </nav>
    {notice && <p className="review-notice" role="status">{notice}</p>}
    {!data ? <LoadState error={error} reload={reload} /> : isMaster
      ? <MasterSection key={section} kind={section as Master} data={data} canManageAdmin={canManageAdmin} saved={message => { setNotice(message); reload() }} />
      : <BalanceTools key={section} data={data} manual={section === 'manual'} notify={setNotice} />}
  </>
}

function MasterSection({ kind, data, canManageAdmin, saved }: { kind: Master; data: Data; canManageAdmin: boolean; saved: (notice: string) => void }) {
  const [editing, setEditing] = useState<MasterRow | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Holiday | null>(null)
  const [search, setSearch] = useState('')
  const [syncYear, setSyncYear] = useState(() => defaultSyncYear())
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const mutation = useMutation()
  const rows = { business_units: data.units, job_titles: data.jobs, employees: data.workers, holidays: data.holidays }[kind]
    .filter(row => ('full_name' in row
      ? matchesWorkerSearch(row, data, search)
      : row.name.toLowerCase().includes(search.trim().toLowerCase())))
  const title = masters[kind]
  async function handleExportEmployees() {
    const blob = await buildEmployeesExcelBlob(rows as Worker[], data.units, data.jobs)
    await downloadBlob(blob, 'karyawan-absenta.xlsx')
  }
  async function handleSyncHolidays() {
    if (syncBusy) return
    setSyncBusy(true)
    setSyncError('')
    try {
      const result = await syncNationalHolidays(syncYear)
      saved(`Sinkronisasi ${result.year} selesai: ${formatSyncSummary(result)}.`)
    } catch (failure) {
      setSyncError(failure instanceof Error ? failure.message : 'Sinkronisasi libur nasional belum berhasil.')
    } finally {
      setSyncBusy(false)
    }
  }
  return <>
    <Card className="review-card">
    <div className="review-line"><h2>{title}</h2><div className="form-actions">
      {kind === 'employees' && <>
        <Button variant="secondary" onClick={() => void handleExportEmployees()}>Ekspor Excel</Button>
        <Button variant="secondary" onClick={() => setImportOpen(true)}>Impor Excel</Button>
      </>}
      <Button onClick={() => setEditing('new')}>Tambah</Button>
    </div></div>
    {kind === 'holidays' && canManageAdmin && <div className="review-sync-bar">
      <label htmlFor="holiday-sync-year" className="review-sync-label">Tahun</label>
      <select id="holiday-sync-year" className="review-sync-select" value={syncYear} disabled={syncBusy}
        onChange={event => setSyncYear(Number(event.target.value))}>
        {SYNC_YEAR_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
      <Button variant="secondary" disabled={syncBusy} onClick={handleSyncHolidays}>
        {syncBusy ? 'Menyinkronkan…' : 'Sinkronkan libur nasional'}
      </Button>
      {syncError && <p className="field-error review-sync-error" role="alert">{syncError}</p>}
    </div>}
    {kind === 'employees' && <FormInput label="Cari karyawan" type="search" value={search} onChange={e => setSearch(e.target.value)} />}
    {rows.length === 0 ? <p>Belum ada data yang cocok.</p> : <ul className="review-master-list">
      {rows.map(row => <li key={row.id}>
        <div><strong>{'full_name' in row ? row.full_name : row.name}</strong>
          <p>{masterDetail(row, data)}</p></div>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => setEditing(row)}
            aria-label={'Ubah ' + ('full_name' in row ? row.full_name : row.name)}>Ubah</Button>
          {'holiday_date' in row && <Button variant="secondary" onClick={() => setDeleting(row)}
            aria-label={'Hapus ' + row.name}>Hapus</Button>}
        </div>
      </li>)}
    </ul>}
    {editing && <MasterDialog kind={kind} data={data} row={editing === 'new' ? undefined : editing}
      close={() => setEditing(null)} saved={() => { setEditing(null); saved('Perubahan tersimpan.') }} />}
    {importOpen && <ImportEmployeesDialog close={() => setImportOpen(false)} saved={message => {
      setImportOpen(false)
      saved(message)
    }} />}
    {deleting && <Modal title="Hapus entri kalender" onClose={() => { if (!mutation.busy) setDeleting(null) }}>
      <div className="account-form"><p>{deleting.name} · {formatDay(deleting.holiday_date)}</p>
        {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
        <Button disabled={mutation.busy} onClick={async () => {
          if (await mutation.run(async () => read(await supabase!.from('holidays').delete().eq('id', deleting.id).select('id').single()))) {
            setDeleting(null); saved('Entri kalender dihapus.')
          }
        }}>Hapus entri kalender</Button>
      </div>
    </Modal>}
    </Card>
    {kind === 'holidays' && canManageAdmin && (
      <HolidayAnnouncementPanel
        units={data.units.filter(unit => unit.is_active).map(unit => ({ id: unit.id, name: unit.name }))}
        onSent={saved}
      />
    )}
  </>
}

function masterDetail(row: MasterRow, data: Data) {
  if ('holiday_date' in row) return formatDay(row.holiday_date) + ' · ' + holidayLabels[holidayCategory(row.is_joint_leave, row.is_observance)]
  const status = row.is_active ? 'Aktif' : 'Nonaktif'
  if ('pm_employee_id' in row) return (data.workers.find(person => person.id === row.pm_employee_id)?.full_name ?? 'PM Unit belum ditunjuk') + ' · ' + status
  if ('requires_am_approval' in row) {
    const defaultApprover = row.default_approver_id
      ? data.workers.find(person => person.id === row.default_approver_id)?.full_name
      : undefined
    return [
      row.requires_am_approval ? 'Butuh Atasan Fungsional' : 'Tanpa Atasan Fungsional',
      row.requires_am_approval && defaultApprover ? `Atasan Fungsional Default: ${defaultApprover}` : '',
      status,
    ].filter(Boolean).join(' · ')
  }
  const ledUnits = data.units.filter(unit => unit.pm_employee_id === row.id).map(unit => 'PM ' + unit.name)
  return [row.employee_code, roleLabel[row.role], data.units.find(unit => unit.id === row.business_unit_id)?.name, ...ledUnits, status].filter(Boolean).join(' · ')
}

function MasterDialog({ kind, data, row, close, saved }: { kind: Master; data: Data; row?: MasterRow; close: () => void; saved: () => void }) {
  const mutation = useMutation()
  const worker = row && 'full_name' in row ? row : undefined
  const unitRow = row && 'pm_employee_id' in row ? row : undefined
  const job = row && 'requires_am_approval' in row ? row : undefined
  const holiday = row && 'holiday_date' in row ? row : undefined
  const [requiresAm, setRequiresAm] = useState(job?.requires_am_approval ?? false)
  async function save(form: FormData) {
    const name = formValue(form, 'name')
    const is_active = form.has('active')
    const category = formValue(form, 'category')
    const needsAm = form.has('requires-am')
    const payloads = {
      business_units: { name, is_active, pm_employee_id: formValue(form, 'pm') || null },
      job_titles: {
        name,
        is_active,
        requires_am_approval: needsAm,
        default_approver_id: needsAm ? formValue(form, 'default-approver') || null : null,
      },
      employees: {
        full_name: name, is_active, employee_code: formValue(form, 'code'), email: formValue(form, 'email').toLowerCase(),
        role: formValue(form, 'role'), assigned_am_id: formValue(form, 'am') || null,
        business_unit_id: formValue(form, 'unit'), job_title_id: formValue(form, 'job'),
      },
      holidays: { name, holiday_date: formValue(form, 'date'), is_joint_leave: category === 'joint', is_observance: category === 'observance' },
    }
    const payload: Record<string, string | boolean | null> = payloads[kind]
    if (row && kind === "employees") delete payload.email
    const table = supabase!.from(kind)
    const request = row ? table.update(payload).eq('id', row.id) : table.insert(payload)
    read(await request.select('id').single())
  }
  const pms = data.workers.filter(person => (person.is_active && ['pm', 'hr', 'gm'].includes(person.role)) || person.id === unitRow?.pm_employee_id)
  const ams = data.workers.filter(person => ((person.is_active && ['am', 'pm'].includes(person.role)) || person.id === worker?.assigned_am_id) && person.id !== worker?.id)
  const jobApprovers = data.workers.filter(person => (person.is_active && ['am', 'pm'].includes(person.role)) || person.id === job?.default_approver_id)
  return <Modal title={(row ? 'Ubah ' : 'Tambah ') + masters[kind]} onClose={() => { if (!mutation.busy) close() }}>
    <SaveForm mutation={mutation} save={save} onSaved={saved}>
      <FormInput label={kind === 'employees' ? 'Nama lengkap' : 'Nama'} name="name"
        defaultValue={row && 'name' in row ? row.name : worker?.full_name} autoComplete="off" required />
      {kind === 'business_units' && <SelectField label="PM Unit" name="pm" defaultValue={unitRow?.pm_employee_id ?? ''}>
        <option value="">Belum ditunjuk</option>
        {pms.map(person => <option key={person.id} value={person.id}>{person.full_name} · {roleLabel[person.role]}</option>)}
      </SelectField>}
      {kind === 'job_titles' && <>
        <label className="review-check">
          <input type="checkbox" name="requires-am" checked={requiresAm} onChange={event => setRequiresAm(event.target.checked)} />
          Butuh persetujuan Atasan Fungsional
        </label>
        {requiresAm && <SelectField label="Atasan Fungsional Default" name="default-approver" defaultValue={job?.default_approver_id ?? ''}>
          <option value="">Ikuti pengaturan perusahaan</option>
          {jobApprovers.map(person => <option key={person.id} value={person.id}>{person.full_name} · {roleLabel[person.role]}</option>)}
        </SelectField>}
      </>}
      {kind === 'employees' && <>
        <FormInput label="ID Karyawan" name="code" defaultValue={worker?.employee_code} autoComplete="off" required />
        <FormInput label="Email kerja" name="email" type="email" defaultValue={worker?.email} autoComplete="off" readOnly={!!worker} required />
        <SelectField label="Peran" name="role" required defaultValue={worker?.role ?? 'staff'}>
          {Object.entries(roleLabel).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        <SelectField label="Bisnis Unit" name="unit" defaultValue={worker?.business_unit_id ?? ''} required>
          <option value="">Pilih Bisnis Unit</option>
          {data.units.filter(unit => unit.is_active || unit.id === worker?.business_unit_id).map(unit =>
            <option key={unit.id} value={unit.id}>{unit.name}</option>)}
        </SelectField>
        <SelectField label="Jabatan" name="job" defaultValue={worker?.job_title_id ?? ''} required>
          <option value="">Pilih jabatan</option>
          {data.jobs.filter(item => item.is_active || item.id === worker?.job_title_id).map(item =>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>
        <SelectField label="Atasan Fungsional" name="am" defaultValue={worker?.assigned_am_id ?? ''}>
          <option value="">Ikuti default jabatan / perusahaan</option>
          {ams.map(person => <option key={person.id} value={person.id}>{person.full_name} · {roleLabel[person.role]}</option>)}
        </SelectField>
      </>}
      {kind === 'holidays' ? <>
        <FormInput label="Tanggal" name="date" type="date" defaultValue={holiday?.holiday_date} required />
        <SelectField label="Jenis hari" name="category" required
          defaultValue={holiday ? holidayCategory(holiday.is_joint_leave, holiday.is_observance) : ''}>
          <option value="" disabled>Pilih jenis hari</option>
          {Object.entries(holidayLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </SelectField>
      </> : <CheckField name="active" label="Aktif" defaultChecked={row && 'is_active' in row ? row.is_active : true} />}
    </SaveForm>
  </Modal>
}

function ImportEmployeesDialog({ close, saved }: { close: () => void; saved: (message: string) => void }) {
  const [parsed, setParsed] = useState<EmployeeExcelParseResult | null>(null)
  const [fileName, setFileName] = useState('')
  const [parseError, setParseError] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')

  async function handleTemplate() {
    const blob = await buildEmployeeExcelTemplateBlob()
    await downloadBlob(blob, 'template-karyawan-absenta.xlsx')
  }

  async function handleFileChange(file: File | null) {
    setSubmitError('')
    setParseError('')
    setParsed(null)
    setFileName(file?.name ?? '')
    if (!file) return
    try {
      setParsed(await parseEmployeeExcelFile(file))
    } catch {
      setParseError('File Excel belum bisa dibaca.')
    }
  }

  async function handleImport() {
    if (busy || !parsed || parsed.rows.length === 0) return
    setBusy(true)
    setSubmitError('')
    try {
      const result = await rpc<{
        inserted: number
        skipped: number
        errors: Array<{ row?: number; code?: string; message?: string } | string>
      }>('fn_import_employees_csv', { p_rows: parsed.rows })
      const errCount = Array.isArray(result.errors) ? result.errors.length : 0
      const suffix = errCount > 0 ? `, ${errCount} gagal` : ''
      saved(`Impor karyawan selesai: ${result.inserted} ditambahkan, ${result.skipped} dilewati${suffix}.`)
    } catch (failure) {
      setSubmitError(failure instanceof Error ? failure.message : 'Impor Excel belum berhasil.')
    } finally {
      setBusy(false)
    }
  }

  return <Modal title="Impor Karyawan (Excel)" onClose={() => { if (!busy) close() }}>
    <div className="account-form">
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={() => void handleTemplate()}>Unduh template Excel</Button>
      </div>
      <div className="field">
        <label htmlFor="employee-excel-file">Pilih file Excel</label>
        <input
          id="employee-excel-file"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={event => void handleFileChange(event.target.files?.[0] ?? null)}
        />
        {fileName && <p className="field-hint">{fileName}</p>}
      </div>
      {parseError && <p className="field-error" role="alert">{parseError}</p>}
      {parsed && <div className="leave-preview-box" role="status">
        <p><strong>{parsed.rows.length}</strong> baris siap diimpor · <strong>{parsed.errors.length}</strong> baris bermasalah</p>
        {parsed.errors.length > 0 && <ul>
          {parsed.errors.slice(0, 10).map((item, idx) => (
            <li key={idx}>Baris {item.row}: {item.message}</li>
          ))}
          {parsed.errors.length > 10 && <li>…dan {parsed.errors.length - 10} baris bermasalah lainnya.</li>}
        </ul>}
      </div>}
      {submitError && <p className="field-error" role="alert">{submitError}</p>}
      <div className="form-actions">
        <Button disabled={busy || !parsed || parsed.rows.length === 0} onClick={() => void handleImport()}>
          {busy ? 'Mengimpor…' : 'Impor sekarang'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={close}>Tutup</Button>
      </div>
    </div>
  </Modal>
}

function BalanceTools({ data, manual, notify }: { data: Data; manual: boolean; notify: (value: string) => void }) {
  const [employee, setEmployee] = useState('')
  const [year, setYear] = useState(today().slice(0, 4))
  const [delta, setDelta] = useState('')
  const [reason, setReason] = useState('')
  const [bulkYear, setBulkYear] = useState(today().slice(0, 4))
  const [bulkQuota, setBulkQuota] = useState('12')
  const [bulkDescription, setBulkDescription] = useState('')
  const [revision, setRevision] = useState(0)
  const request = useRef<{ signature: string; id: string } | null>(null)
  const bulkResult = useRef<{ year: number; quota: number; granted: number; skipped: number } | null>(null)
  const reasonInput = useRef<HTMLTextAreaElement>(null)
  const mutation = useMutation()
  const bulkMutation = useMutation()
  const ledger = useLoad(employee + '/' + year + '/' + revision, async signal => {
    if (manual || !employee || !/^[1-9]\d{3}$/.test(year)) return []
    return read<LedgerEntry[]>(await supabase!.from('leave_balance_ledger')
      .select('id,entry_type,delta_days,balance_after,description,created_at').eq('employee_id', employee)
      .eq('year', year).order('id', { ascending: false }).limit(25).abortSignal(signal))
  })
  useEffect(() => { notify('') }, [employee, year])
  async function saveBulk(form: FormData) {
    const p_year = Number(formValue(form, 'bulk-year'))
    const p_quota = Number(formValue(form, 'bulk-quota'))
    const p_description = formValue(form, 'bulk-description') || null
    const result = await rpc<{ year: number; quota: number; granted: number; skipped: number }>('fn_grant_annual_quota', {
      p_year,
      p_quota,
      p_description,
    })
    bulkResult.current = result
  }
  async function save(form: FormData) {
    const p_employee = formValue(form, 'employee')
    if (!manual) {
      await rpc('fn_record_balance', { p_employee, p_year: Number(year), p_entry_type: 'hr_adjustment',
        p_delta: Number(formValue(form, 'delta')), p_description: formValue(form, 'reason') })
      return
    }
    const params = { p_employee, p_start: formValue(form, 'start'), p_end: formValue(form, 'end'),
      p_duration: formValue(form, 'duration'), p_note: formValue(form, 'note') }
    const signature = JSON.stringify(params)
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
    await rpc('fn_record_manual_leave', { p_id: request.current.id, ...params })
  }
  function applyReverseAdjustment(entry: LedgerEntry) {
    setDelta(String(-entry.delta_days))
    setReason('Koreksi: ' + (entry.description || 'Penyesuaian saldo'))
    requestAnimationFrame(() => {
      reasonInput.current?.focus()
    })
  }
  return <>
    {!manual && <Card className="review-card"><h2>Bagikan Kuota Tahunan</h2>
      <SaveForm mutation={bulkMutation} save={saveBulk} label="Bagikan kuota"
        onSaved={() => {
          const result = bulkResult.current
          bulkResult.current = null
          setBulkDescription('')
          setRevision(value => value + 1)
          if (result) {
            notify(`Kuota tahun ${result.year} dibagikan: ${result.granted} karyawan menerima ${formatDays(result.quota)}, ${result.skipped} dilewati.`)
          } else {
            notify('Kuota tahunan dibagikan.')
          }
        }}>
        <div className="review-grid">
          <FormInput label="Tahun" name="bulk-year" type="number" min={1900} max={9999} value={bulkYear}
            onChange={event => setBulkYear(event.target.value)} required />
          <FormInput label="Kuota per karyawan" name="bulk-quota" type="number" min={0.5} step={0.5} value={bulkQuota}
            onChange={event => setBulkQuota(event.target.value)} required />
        </div>
        <FormInput label="Keterangan" name="bulk-description" value={bulkDescription}
          onChange={event => setBulkDescription(event.target.value)} />
      </SaveForm>
    </Card>}
    <Card className="review-card"><h2>{manual ? 'Catat Manual' : 'Sesuaikan Saldo'}</h2>
      <SaveForm key={manual ? revision : 'adjust'} mutation={mutation} save={save} label={manual ? 'Catat cuti' : 'Simpan penyesuaian'}
        onSaved={() => {
          request.current = null
          if (!manual) {
            setDelta('')
            setReason('')
          }
          setRevision(value => value + 1)
          notify(manual ? 'Cuti tahunan tercatat.' : 'Penyesuaian saldo tercatat.')
        }}>
        <SelectField label="Karyawan" name="employee" value={employee} onChange={event => setEmployee(event.target.value)} required>
          <option value="">Pilih karyawan</option>
          {data.workers.filter(worker => !manual || worker.is_active).map(worker =>
            <option key={worker.id} value={worker.id}>{worker.full_name} · {worker.employee_code}</option>)}
        </SelectField>
        {manual ? <>
          <div className="review-grid">
            <FormInput label="Tanggal mulai" name="start" type="date" required />
            <FormInput label="Tanggal selesai" name="end" type="date" required />
          </div>
          <SelectField label="Durasi" name="duration" required>
            {Object.entries(durationLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </SelectField>
          <FormTextArea label="Catatan" id="manual-note" name="note" required />
        </> : <>
          <div className="review-grid">
            <FormInput label="Tahun" name="year" type="number" min={1900} max={9999} value={year}
              onChange={event => setYear(event.target.value)} required />
            <FormInput label="Perubahan saldo" name="delta" type="number" step={0.5} value={delta}
              onChange={event => setDelta(event.target.value)} required aria-describedby="balance-help" />
          </div>
          <p id="balance-help">Masukkan angka positif untuk menambah atau angka negatif untuk mengurangi saldo.</p>
          <FormTextArea label="Alasan penyesuaian" id="balance-reason" name="reason" ref={reasonInput} value={reason}
            onChange={event => setReason(event.target.value)} required />
        </>}
      </SaveForm>
    </Card>
    {!manual && employee && /^[1-9]\d{3}$/.test(year) && <Card className="review-card"><h2>Buku Besar Saldo</h2>
      {ledger.data ? ledger.data.length === 0 ? <p>Belum ada mutasi pada tahun ini.</p> :
        <ul className="review-timeline">{ledger.data.map(entry => <li key={entry.id}>
          <strong>{entry.description ?? 'Mutasi saldo'}</strong>
          <p>{formatTime(entry.created_at)} · {entry.delta_days > 0 ? '+' : ''}{formatDays(entry.delta_days)} · Saldo {formatDays(entry.balance_after)}</p>
          {entry.entry_type === 'hr_adjustment' && <div className="form-actions">
            <Button variant="secondary" onClick={() => applyReverseAdjustment(entry)}>Koreksi balik</Button>
          </div>}
        </li>)}</ul> : <LoadState error={ledger.error} reload={ledger.reload} />}
    </Card>}
  </>
}
