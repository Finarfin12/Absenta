import { useState } from 'react'
import { ArrowLeft, CalendarHeart, Download, FileDown, Plus, Users } from 'lucide-react'
import { LeaveNav } from '../../app/LeaveNav'
import { Badge, Button, Card, Modal } from '../../components/ui'
import { supabase, type Profile } from '../../lib/account'
import { formatHolidayCountdown, getNextOfficialHoliday, getTodayOnLeave } from '../../lib/dailySummary'
import type { EmployeeRole } from '../../lib/leave'
import {
  cancelLeave, fetchBalance, fetchCalendar, getRequest, leaveBucket, listRequests, pageSize, type LeaveRequest, type LeaveStatus, type LedgerEntry,
} from '../../lib/leave-api'
import { downloadLeaveReceiptPdf } from '../../lib/leaveReceiptPdf'
import { downloadBlob } from '../review/download'
import { Calendar } from './Calendar'
import { LeaveForm } from './LeaveForm'
import { dateRange, dateValue, displayStatus, durationLabels, formatDay, formatDays, formatTime, LoadState, Pagination, StatusBadge, TextArea, toDate, today, useLoad } from './shared'

const leaveTitles = {
  account: 'Beranda', apply: 'Ajukan cuti', requests: 'Cuti saya', balance: 'Riwayat saldo',
}
export type LeavePage = keyof typeof leaveTitles
const approvalLabels = { am: 'AM', pm: 'PM Unit', hr: 'HR', gm: 'GM' }
const decisionLabels = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }

function nextMonthEnd(isoDay: string) {
  const date = toDate(isoDay)
  date.setUTCMonth(date.getUTCMonth() + 2, 0)
  return dateValue(date)
}

export function LeavePages({ page, employee, role, canManageAdmin, profile, requestId, editing }: {
  page: LeavePage; employee: string; role: EmployeeRole; canManageAdmin: boolean; profile?: Profile; requestId?: string; editing: boolean
}) {
  return <main id="main" className="leave-shell" tabIndex={-1}>
    <LeaveNav page={page} role={role} canManageAdmin={canManageAdmin} />
    {page === 'account' && <DailySummaryCard />}
    {page === 'account' && <Calendar role={role} />}
    {page === 'apply' && <LeaveForm employee={employee} profile={profile} />}
    {page === 'requests' && (requestId ? <Detail key={requestId} employee={employee} profile={profile} id={requestId} editing={editing} /> : <Requests employee={employee} />)}
    {page === 'balance' && <BalanceHistory employee={employee} />}
    {page === 'account' && <div className="form-actions">
      <a className="button button-secondary" href="#/profil">Lihat profil</a>
      <a className="button button-secondary" href="#/riwayat-saldo">Cek sisa cuti</a>
    </div>}
  </main>
}

function DailySummaryCard() {
  const currentDay = today()
  const rangeEnd = nextMonthEnd(currentDay)
  const { data, error } = useLoad('daily-summary/' + currentDay, signal => fetchCalendar(currentDay, rangeEnd, 'all', signal))
  const todayOnLeave = data
    ? getTodayOnLeave(
      data.leaves.map(item => ({
        employee_name: item.name,
        business_unit_name: item.unit,
        start_date: item.start,
        end_date: item.end,
        status: item.status,
      })),
      currentDay,
    )
    : []
  const nextHoliday = data
    ? getNextOfficialHoliday(
      data.holidays.map(item => ({
        holiday_date: item.date,
        name: item.name,
        is_joint_leave: item.joint,
        is_observance: item.is_observance,
      })),
      currentDay,
    )
    : null

  return <Card className="daily-summary-card" aria-labelledby="daily-summary-title">
    <h2 id="daily-summary-title">Cuti Hari Ini & Libur Terdekat</h2>
    <div className="daily-summary-grid">
      <div className="daily-summary-block">
        <div className="daily-summary-heading"><Users size={16} aria-hidden="true" /><strong>Cuti hari ini</strong></div>
        {!data ? <p>{error ? 'Ringkasan belum tersedia.' : 'Memuat ringkasan…'}</p>
          : todayOnLeave.length === 0 ? <p>Tidak ada rekan yang cuti hari ini.</p>
          : <ul className="daily-summary-list">{todayOnLeave.map((person, index) => <li key={index}>
            <span className="daily-summary-name">{person.employee_name}</span>
            {person.business_unit_name && <span className="daily-summary-unit">{person.business_unit_name}</span>}
          </li>)}</ul>}
      </div>
      <div className="daily-summary-block">
        <div className="daily-summary-heading"><CalendarHeart size={16} aria-hidden="true" /><strong>Libur terdekat</strong></div>
        {!data ? <p>{error ? 'Jadwal libur belum tersedia.' : 'Memuat jadwal libur…'}</p>
          : !nextHoliday ? <p>Belum ada libur resmi dalam rentang waktu ini.</p>
          : <div className="daily-summary-holiday">
            <div className="daily-summary-holiday-row">
              <strong>{nextHoliday.name}</strong>
              <Badge tone={nextHoliday.is_joint_leave ? 'warning' : 'accent'}>
                {formatHolidayCountdown(nextHoliday.daysUntil)}
              </Badge>
            </div>
            <p>{formatDay(nextHoliday.holiday_date)}{nextHoliday.is_joint_leave ? ' · Cuti bersama' : ' · Libur nasional'}</p>
          </div>}
      </div>
    </div>
  </Card>
}

function Requests({ employee }: { employee: string }) {
  const [page, setPage] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'' | LeaveStatus>('')
  const { data, error, reload } = useLoad(
    employee + '/' + page + '/' + (statusFilter || 'all'),
    signal => listRequests(employee, page, signal, statusFilter || null),
  )
  return <>
    <div className="leave-heading">
      <div><h1>Cuti saya</h1><p>Lihat status dan detail pengajuan cuti Anda.</p></div>
      <a className="button button-primary" href="#/ajukan-cuti"><Plus size={18} aria-hidden="true" />Ajukan cuti</a>
    </div>
    <div className="field" style={{ maxWidth: 260, marginBottom: 14 }}>
      <label htmlFor="requests-status-filter">Status</label>
      <select
        id="requests-status-filter"
        value={statusFilter}
        onChange={event => {
          setStatusFilter(event.target.value as '' | LeaveStatus)
          setPage(0)
        }}
      >
        <option value="">Semua status</option>
        <option value="pending">Menunggu</option>
        <option value="approved">Disetujui</option>
        <option value="rejected">Ditolak</option>
        <option value="cancel_requested">Pembatalan diajukan</option>
        <option value="cancelled">Dibatalkan</option>
      </select>
    </div>
    <Card className="leave-list" aria-label="Daftar pengajuan">
      {data ? data.length === 0 ? <p className="leave-empty">{statusFilter ? 'Belum ada pengajuan dengan status ini.' : 'Belum ada pengajuan cuti.'}</p> : <>
        <ul>{data.slice(0, pageSize).map(row => <li key={row.id}>
          <a className="leave-request-link" href={'#/cuti-saya/' + row.id}>
            <div><strong>{dateRange(row.start_date, row.end_date)}</strong><p>{row.request_code} · {formatDays(row.working_days)}</p></div>
            <StatusBadge status={displayStatus(row.status, row.end_date)} />
          </a>
        </li>)}</ul>
        <Pagination page={page} count={data.length} change={setPage} />
      </> : <div className="leave-empty"><LoadState error={error} reload={reload} /></div>}
    </Card>
  </>
}

function Detail({ employee, profile, id, editing }: { employee: string; profile?: Profile; id: string; editing: boolean }) {
  const { data, error, reload } = useLoad(employee + '/' + id + '/' + editing, signal => getRequest(employee, id, signal))
  const [cancel, setCancel] = useState(false)
  const [message, setMessage] = useState('')
  const [download, setDownload] = useState(false)
  const [receiptBusy, setReceiptBusy] = useState(false)
  const editable = data?.status === 'pending' && data.end_date >= today()
  if (editing && data && editable) return <LeaveForm key={data.updated_at} request={data} employee={employee} profile={profile} />

  const pdfButtonLabel = !data ? 'Unduh PDF'
    : (data.status === 'approved' || data.status === 'completed') ? 'Unduh bukti cuti'
    : (data.status === 'pending' || data.status === 'cancel_requested') ? 'Unduh draf PDF'
    : 'Unduh ringkasan PDF'

  async function downloadReceipt() {
    if (!data || receiptBusy) return
    setMessage('')
    setReceiptBusy(true)
    try {
      await downloadLeaveReceiptPdf({
        request_code: data.request_code,
        status: data.status,
        employee_name: profile?.full_name ?? 'Karyawan',
        employee_code: profile?.employee_code ?? null,
        business_unit_name: profile?.business_units?.name ?? null,
        start_date: data.start_date,
        end_date: data.end_date,
        duration_type: data.duration_type,
        working_days: data.working_days,
        reason: data.reason,
        approvals: data.leave_approvals
          .slice()
          .sort((a, b) => a.sequence_order - b.sequence_order)
          .map(item => ({
            role: item.approver_role,
            status: item.status,
            acted_at: item.acted_at,
          })),
      })
    } catch {
      setMessage('Dokumen PDF belum bisa diunduh.')
    } finally {
      setReceiptBusy(false)
    }
  }

  async function downloadAttachment(path: string) {
    setMessage('')
    setDownload(true)
    try {
      const result = await supabase!.storage.from(leaveBucket).download(path)
      if (result.error) { setMessage('Lampiran belum bisa diunduh.'); return }
      const ext = path.split('.').at(-1)
      const filename = `${data?.request_code || 'lampiran-cuti'}.${ext}`
      await downloadBlob(result.data, filename)
    } catch {
      setMessage('Lampiran belum bisa diunduh.')
    } finally {
      setDownload(false)
    }
  }

  return <>
    <a className="leave-back" href="#/cuti-saya"><ArrowLeft size={16} aria-hidden="true" />Cuti saya</a>
    <div className="leave-heading"><div><h1>Detail Pengajuan</h1>{data && <p>{data.request_code}</p>}</div>
      {data && <StatusBadge status={displayStatus(data.status, data.end_date)} />}
    </div>
    {data === undefined ? <LoadState error={error} reload={reload} /> : !data ? <p>Pengajuan tidak ditemukan.</p> : <>
      <div className="leave-detail-grid">
        <Card className="leave-form-card" aria-labelledby="detail-type">
          <h2 id="detail-type">Cuti Tahunan</h2>
          <dl className="identity-list detail-list">
            <div><dt>Tanggal cuti</dt><dd>{dateRange(data.start_date, data.end_date)}</dd></div>
            <div><dt>Durasi</dt><dd>{durationLabels[data.duration_type]} · {formatDays(data.working_days)}</dd></div>
            <div><dt>Alasan</dt><dd className="preserve-lines">{data.reason}</dd></div>
            {data.cancel_reason && <div><dt>Alasan pembatalan</dt><dd className="preserve-lines">{data.cancel_reason}</dd></div>}
          </dl>
          {data.attachment_path && <Button variant="secondary" disabled={download} onClick={() => void downloadAttachment(data.attachment_path!)}>
            <Download size={17} aria-hidden="true" />Unduh lampiran
          </Button>}
          {message && <p role="status">{message}</p>}
          <div className="form-actions">
            <Button variant="secondary" disabled={receiptBusy} onClick={() => void downloadReceipt()}>
              <FileDown size={17} aria-hidden="true" />{receiptBusy ? 'Menyiapkan PDF…' : pdfButtonLabel}
            </Button>
            {editable && <>
              <a className="button button-primary" href={'#/cuti-saya/' + data.id + '/ubah'}>Ubah pengajuan</a>
              <Button variant="secondary" onClick={() => setCancel(true)}>Batalkan pengajuan</Button>
            </>}
            {data.status === 'approved' && data.start_date > today() &&
              <Button variant="secondary" onClick={() => setCancel(true)}>Ajukan pembatalan</Button>}
          </div>
        </Card>
        <Card className="leave-form-card" aria-labelledby="approval-timeline">
          <h2 id="approval-timeline">Linimasa pengajuan</h2>
          <ol className="leave-timeline">
            <li><strong>Pengajuan dikirim</strong><p>{formatTime(data.created_at)}</p></li>
            {data.leave_approvals.slice().sort((a, b) => a.sequence_order - b.sequence_order).map(approval => <li key={approval.sequence_order}>
              <strong>{approvalLabels[approval.approver_role]}</strong>
              <p>{decisionLabels[approval.status]}{approval.acted_at && ' · ' + formatTime(approval.acted_at)}</p>
              {approval.note && <p className="preserve-lines">{approval.note}</p>}
            </li>)}
            {data.leave_approvals.length === 0 && <li><strong>Pengajuan eksekutif</strong><p>Persetujuan tercatat saat pengajuan dikirim.</p></li>}
            {data.status !== 'pending' && <li><StatusBadge status={displayStatus(data.status, data.end_date)} /><p>{formatTime(data.updated_at)}</p></li>}
          </ol>
        </Card>
      </div>
      {cancel && <CancelDialog request={data} close={() => setCancel(false)} onDone={() => {
        setCancel(false)
        if (editing) window.location.hash = '#/cuti-saya/' + id
        reload()
        setMessage(data.status === 'approved' ? 'Pembatalan diajukan ke HR.' : 'Pengajuan dibatalkan.')
      }} />}
    </>}
  </>
}

function CancelDialog({ request, close, onDone }: { request: LeaveRequest; close: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const needsReason = request.status === 'approved'
  const title = needsReason ? 'Ajukan pembatalan' : 'Batalkan pengajuan'
  return <Modal title={title} onClose={() => { if (!busy) close() }}>
    <form className="account-form" noValidate onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      if (needsReason && !reason.trim()) { setError('Isi alasan pembatalan.'); return }
      setError('')
      setBusy(true)
      try { await cancelLeave(request.id, reason); onDone() }
      catch (failure) { setError((failure as Error).message) }
      finally { setBusy(false) }
    }}>
      {needsReason ? <TextArea id="cancel-reason" required label="Alasan pembatalan" rows={3} value={reason}
        error={error === 'Isi alasan pembatalan.' ? error : undefined} onChange={event => { setReason(event.target.value); setError('') }} />
        : <p>Pengajuan ini akan dihapus dari antrean persetujuan.</p>}
      {error && error !== 'Isi alasan pembatalan.' && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button type="submit" disabled={busy}>{title}</Button>
        <Button variant="secondary" disabled={busy} onClick={close}>Kembali</Button>
      </div>
    </form>
  </Modal>
}

const ledgerLabels: Record<LedgerEntry['entry_type'], string> = {
  annual_quota: 'Kuota tahunan', leave_deduction: 'Pemotongan cuti',
  cancel_refund: 'Pengembalian saldo', hr_adjustment: 'Penyesuaian saldo',
}

function BalanceHistory({ employee }: { employee: string }) {
  const current = Number(today().slice(0, 4))
  const [query, setQuery] = useState({ year: current, page: 0 })
  const { data, error, reload } = useLoad(employee + '/' + query.year + '/' + query.page,
    signal => fetchBalance(employee, query.year, query.page, signal))
  const { balance, entries } = data ?? {}
  return <>
    <div className="leave-heading">
      <div><h1>Riwayat saldo</h1><p>Buku besar Cuti Tahunan</p></div>
      <form className="year-filter" onSubmit={event => {
        event.preventDefault()
        const year = Number(new FormData(event.currentTarget).get('year'))
        setQuery({ year, page: 0 })
      }}>
        <label htmlFor="ledger-year">Tahun</label>
        <input type="number" id="ledger-year" name="year" defaultValue={current} min="1" max="9999" step="1" required />
        <Button type="submit" variant="secondary">Tampilkan</Button>
      </form>
    </div>
    {balance && entries ? <>
      <dl className="ledger-balances">
        {Object.entries({ Kuota: balance.quota, Terpakai: balance.used, Menunggu: balance.pending, 'Sisa tersedia': balance.available })
          .map(([label, value]) => <div key={label} className="card"><dt>{label}</dt><dd>{formatDays(value)}</dd></div>)}
      </dl>
      <Card className="leave-ledger" aria-labelledby="ledger-entries">
        <h2 id="ledger-entries">Mutasi saldo {query.year}</h2>
        {entries.length === 0 ? <p>Belum ada mutasi pada tahun ini.</p> : <>
          <table>
            <thead><tr><th scope="col">Tanggal</th><th scope="col">Jenis mutasi</th><th scope="col">Perubahan</th><th scope="col">Saldo akhir</th><th scope="col">Keterangan</th></tr></thead>
            <tbody>{entries.slice(0, pageSize).map(entry => <tr key={entry.id}>
              <td><span className="ledger-mobile-label" aria-hidden="true">Tanggal</span>{formatTime(entry.created_at)}</td>
              <td><span className="ledger-mobile-label" aria-hidden="true">Jenis mutasi</span>{ledgerLabels[entry.entry_type]}</td>
              <td><span className="ledger-mobile-label" aria-hidden="true">Perubahan</span>
                <span className={entry.delta_days > 0 ? 'delta-positive' : 'delta-negative'}>{entry.delta_days > 0 ? '+' : '−'}{formatDays(Math.abs(entry.delta_days))}</span></td>
              <td><span className="ledger-mobile-label" aria-hidden="true">Saldo akhir</span>{formatDays(entry.balance_after)}</td>
              <td><span className="ledger-mobile-label" aria-hidden="true">Keterangan</span>{entry.description}</td>
            </tr>)}</tbody>
          </table>
          <Pagination page={query.page} count={entries.length} change={page => setQuery({ ...query, page })} />
        </>}
      </Card>
    </> : <LoadState error={error} reload={reload} />}
  </>
}
