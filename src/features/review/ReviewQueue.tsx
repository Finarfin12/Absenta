import { useState, type FormEvent } from 'react'
import { FileDown } from 'lucide-react'
import { Badge, Button, Card, Modal } from '../../components/ui'
import { supabase } from '../../lib/account'
import { isPendingOverdue } from '../../lib/dailySummary'
import type { EmployeeRole } from '../../lib/leave'
import { leaveBucket } from '../../lib/leave-api'
import { downloadLeaveReceiptPdf } from '../../lib/leaveReceiptPdf'
import { dateRange, displayStatus, durationLabels, formatDays, formatTime, LoadState, StatusBadge, TextArea, useLoad } from '../leave/shared'
import { read, rpc, type ReviewApproval, type ReviewRow, type Summary } from './api'
import { useMutation } from './fields'

const labels = { pm: 'PM Unit', am: 'AM', hr: 'HR', gm: 'GM' }
const decisions = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }
type Decision = { approval: ReviewApproval; decision: 'approved' | 'rejected'; override: boolean }

export function approverRoleLabel(approval: Pick<ReviewApproval, 'role' | 'assigned_job_title'>): string {
  if (approval.role === 'am') {
    const title = approval.assigned_job_title?.trim()
    if (title) return title
  }
  return labels[approval.role]
}

export function approverOnLeaveLabel(approval: Pick<ReviewApproval, 'role' | 'assigned_job_title'>): string {
  const title = approval.role === 'am' ? approval.assigned_job_title?.trim() : ''
  return `${title || approval.role.toUpperCase()} sedang cuti`
}

export function matchesReviewSearch(
  row: Pick<ReviewRow, 'employee_name' | 'unit_name' | 'request_code'>,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [row.employee_name, row.unit_name, row.request_code]
    .some(value => (value ?? '').toLowerCase().includes(needle))
}

export function ReviewQueue({ role, canManageAdmin, requestId, cancellations }: {
  role: EmployeeRole; canManageAdmin: boolean; requestId?: string; cancellations: boolean
}) {
  const base = cancellations ? '#/pembatalan' : '#/persetujuan'
  const { data, error, reload } = useLoad(base + (requestId ?? ''), async signal => {
    let rows = await rpc<ReviewRow[]>('fn_review_workspace', { p_request: requestId ?? null, p_cancellations: cancellations }, signal)
    if (cancellations && requestId && !rows.length && role === 'hr') {
      // A cancellation notice still opens the request after HR records a decision.
      rows = await rpc<ReviewRow[]>('fn_review_workspace', { p_request: requestId, p_cancellations: false }, signal)
    }
    const missingIds = rows.filter(row => !row.created_at).map(row => row.id)
    if (missingIds.length > 0 && supabase) {
      try {
        const meta = await supabase.from('leave_requests').select('id,created_at').in('id', missingIds).abortSignal(signal)
        if (!meta.error && meta.data) {
          const createdMap = new Map(meta.data.map(item => [item.id as string, item.created_at as string]))
          rows = rows.map(row => ({ ...row, created_at: row.created_at ?? createdMap.get(row.id) }))
        }
      } catch {
        // Keep queue rendering even if created_at metadata cannot be supplemented.
      }
    }
    return rows
  })
  const [query, setQuery] = useState('')
  const [reminderBusy, setReminderBusy] = useState(false)
  const [reminderNotice, setReminderNotice] = useState('')
  const [reminderError, setReminderError] = useState('')
  const nowMs = Date.now()
  async function sendOverdueReminders() {
    if (reminderBusy) return
    setReminderBusy(true)
    setReminderNotice('')
    setReminderError('')
    try {
      const result = await rpc<{ reminded: number; skipped: number; hours: number }>('fn_send_overdue_approval_reminders', { p_hours: 48 })
      setReminderNotice(`Pengingat >${result.hours} jam selesai: ${result.reminded} terkirim, ${result.skipped} dilewati.`)
    } catch (failure) {
      setReminderError(failure instanceof Error ? failure.message : 'Pengingat belum berhasil dikirim.')
    } finally {
      setReminderBusy(false)
    }
  }
  if (requestId) return <>
    <a className="button button-secondary review-back" href={base}>Kembali ke antrean</a>
    {!data ? <LoadState error={error} reload={reload} /> : data[0]
      ? <ReviewDetail row={data[0]} cancellations={cancellations} reload={reload} />
      : <p>Pengajuan ini tidak tersedia di antrean.</p>}
  </>
  const filtered = data ? data.filter(row => matchesReviewSearch(row, query)) : undefined
  return <>
    <div className="leave-heading">
      <h1>{cancellations ? 'Permintaan pembatalan' : 'Antrean persetujuan'}</h1>
      <div className="form-actions">
        {!cancellations && canManageAdmin && (
          <Button variant="secondary" disabled={reminderBusy} onClick={() => void sendOverdueReminders()}>
            {reminderBusy ? 'Mengirim…' : 'Kirim pengingat >48 jam'}
          </Button>
        )}
        <Button variant="secondary" onClick={reload}>Muat ulang</Button>
      </div>
    </div>
    {reminderNotice && <p className="review-notice" role="status">{reminderNotice}</p>}
    {reminderError && <p className="field-error" role="alert">{reminderError}</p>}
    {canManageAdmin && <a className="button button-secondary review-back"
      href={cancellations ? (role === 'hr' ? '#/persetujuan' : '#/administrasi') : '#/pembatalan'}>
      {cancellations ? (role === 'hr' ? 'Antrean persetujuan' : 'Administrasi') : 'Permintaan pembatalan'}
    </a>}
    {!cancellations && role === 'gm' && <GmSummary />}
    <div className="field" style={{ maxWidth: 360, marginBottom: 14 }}>
      <label htmlFor="review-search">Cari pengajuan</label>
      <input
        id="review-search"
        type="search"
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder="Cari nama, unit, atau kode"
      />
    </div>
    <Card className="leave-list" aria-label={cancellations ? 'Daftar pembatalan' : 'Daftar antrean persetujuan'}>
      {!filtered || !data ? <div className="leave-empty"><LoadState error={error} reload={reload} /></div>
        : data.length === 0 ? <p className="leave-empty">Belum ada pengajuan dalam antrean.</p>
        : filtered.length === 0 ? <p className="leave-empty">Tidak ada pengajuan yang cocok dengan pencarian.</p>
        : <ul>{filtered.map(row => {
          const overdue = (row.status === 'pending' || row.status === 'cancel_requested')
            && !!row.created_at
            && isPendingOverdue(row.created_at, nowMs)
          return <li key={row.id}>
            <a className="leave-request-link review-row" href={base + '/' + row.id}>
              <div><strong>{row.employee_name}</strong><p>{row.unit_name} · {row.request_code}</p>
                <p>{dateRange(row.start_date, row.end_date)} · {formatDays(row.working_days)}</p></div>
              <div className="review-badges"><StatusBadge status={row.status} />
                {overdue && <span className="badge overdue-badge">Menunggu &gt; 48 jam</span>}
                {row.approvals.some(a => a.delegated) && <Badge>Delegasi</Badge>}
                {row.approvals.filter(a => a.on_leave).map(a => <Badge key={a.id} tone="warning">{approverOnLeaveLabel(a)}</Badge>)}
              </div>
            </a>
          </li>
        })}</ul>}
    </Card>
  </>
}

function GmSummary() {
  const { data, error, reload } = useLoad('gm-leave-summary', signal => rpc<Summary>('fn_gm_leave_summary', {}, signal))
  return <Card className="review-card">
    <h2>Ringkasan cuti</h2>
    {data ? <dl className="review-metrics">
      <div><dt>Pengajuan menunggu</dt><dd>{data.pending}</dd></div>
      <div><dt>Karyawan cuti hari ini</dt><dd>{data.on_leave_today}</dd></div>
      <div><dt>Hari kerja dari cuti yang dimulai bulan ini</dt><dd>{formatDays(data.approved_days_this_month)}</dd></div>
    </dl> : <LoadState error={error} reload={reload} />}
  </Card>
}

function ReviewDetail({ row, cancellations, reload }: { row: ReviewRow; cancellations: boolean; reload: () => void }) {
  const [decision, setDecision] = useState<Decision | null>(null)
  const [cancel, setCancel] = useState<boolean | null>(null)
  const [attachmentError, setAttachmentError] = useState('')
  const [receiptBusy, setReceiptBusy] = useState(false)
  async function attachment() {
    try {
      const file = read(await supabase!.storage.from(leaveBucket).download(row.attachment_path!))
      const { downloadBlob } = await import('./download')
      await downloadBlob(file, row.request_code + '.' + row.attachment_path!.split('.').pop())
    } catch { setAttachmentError('Lampiran belum bisa diunduh.') }
  }
  async function receipt() {
    if (receiptBusy) return
    setAttachmentError('')
    setReceiptBusy(true)
    try {
      await downloadLeaveReceiptPdf({
        request_code: row.request_code,
        status: row.status,
        employee_name: row.employee_name,
        business_unit_name: row.unit_name,
        start_date: row.start_date,
        end_date: row.end_date,
        duration_type: row.duration_type,
        working_days: row.working_days,
        reason: row.reason,
        approvals: row.approvals.map(item => ({
          role: item.role,
          role_label: approverRoleLabel(item),
          name: item.acted_name ?? item.assigned_name,
          status: item.status,
          acted_at: item.acted_at,
        })),
      })
    } catch {
      setAttachmentError('Bukti cuti belum bisa diunduh.')
    } finally {
      setReceiptBusy(false)
    }
  }
  return <>
    <div className="leave-heading"><div><h1>Detail pengajuan</h1><p>{row.request_code}</p></div>
      <StatusBadge status={displayStatus(row.status, row.end_date)} /></div>
    <Card className="review-card">
      <h2>{row.employee_name}</h2>
      <dl className="identity-list">
        <div><dt>Bisnis Unit</dt><dd>{row.unit_name}</dd></div>
        <div><dt>Tanggal cuti</dt><dd>{dateRange(row.start_date, row.end_date)}</dd></div>
        <div><dt>Durasi</dt><dd>{durationLabels[row.duration_type]} · {formatDays(row.working_days)}</dd></div>
        <div><dt>Alasan cuti</dt><dd>{row.reason}</dd></div>
        {row.cancel_reason && <div><dt>Alasan pembatalan</dt><dd>{row.cancel_reason}</dd></div>}
      </dl>
      <div className="form-actions">
        {row.attachment_path && <Button variant="secondary" onClick={() => void attachment()}>Unduh lampiran</Button>}
        {row.status === 'approved' && <Button variant="secondary" disabled={receiptBusy} onClick={() => void receipt()}>
          <FileDown size={17} aria-hidden="true" />{receiptBusy ? 'Menyiapkan PDF…' : 'Unduh bukti cuti'}
        </Button>}
      </div>
      {attachmentError && <p className="field-error" role="alert">{attachmentError}</p>}
    </Card>
    <Card className="review-card">
      <h2>Linimasa persetujuan</h2>
      {row.approvals.length === 0 ? <p>Cuti langsung tercatat.</p> : <ol className="review-timeline">
        {row.approvals.map(approval => <li key={approval.id}>
          <div className="review-line"><strong>{approverRoleLabel(approval)} · {approval.assigned_name}</strong>
            <Badge tone={approval.status === 'approved' ? 'success' : approval.status === 'pending' ? 'warning' : 'accent'}>
              {decisions[approval.status]}
            </Badge></div>
          {approval.action_type === 'delegated' && <p>{approval.acted_name} atas nama {approval.assigned_name}</p>}
          {approval.action_type?.endsWith('_override') && <p>{approval.acted_name} mengambil alih keputusan</p>}
          {approval.acted_at && <p>{formatTime(approval.acted_at)}</p>}
          {approval.note && <p>{approval.note}</p>}
          {approval.delegated && <Badge>Delegasi</Badge>}
          {approval.on_leave && <Badge tone="warning">{approverOnLeaveLabel(approval)}</Badge>}
          {approval.can_decide && <div className="form-actions">
            <Button onClick={() => setDecision({ approval, decision: 'approved', override: false })}>Setujui</Button>
            <Button variant="secondary" onClick={() => setDecision({ approval, decision: 'rejected', override: false })}>Tolak</Button>
          </div>}
          {approval.can_override && <Button variant="secondary" onClick={() =>
            setDecision({ approval, decision: 'approved', override: true })}>Ambil alih keputusan</Button>}
        </li>)}
      </ol>}
      {cancellations && row.status === 'cancel_requested' && <div className="form-actions">
        <Button onClick={() => setCancel(true)}>Setujui pembatalan</Button>
        <Button variant="secondary" onClick={() => setCancel(false)}>Tolak pembatalan</Button>
      </div>}
    </Card>
    {decision && <DecisionDialog decision={decision} close={() => setDecision(null)} done={reload} />}
    {cancel !== null && <CancellationDialog id={row.id} approve={cancel} close={() => setCancel(null)} done={() => {
      window.location.hash = '#/pembatalan'
    }} />}
  </>
}

function DecisionDialog({ decision, close, done }: { decision: Decision; close: () => void; done: () => void }) {
  const mutation = useMutation()
  const [note, setNote] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [value, setValue] = useState(decision.decision)
  const required = decision.override || decision.decision === 'rejected'
  const title = decision.override ? 'Ambil alih keputusan' : decision.decision === 'approved' ? 'Setujui pengajuan' : 'Tolak pengajuan'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (required && !note.trim()) {
      setInvalid(true)
      document.getElementById('review-note')?.focus()
      return
    }
    if (await mutation.run(() => rpc('fn_decide_leave', {
      p_approval: decision.approval.id, p_decision: value, p_note: note.trim() || null, p_override: decision.override,
    }))) { close(); done() }
  }
  return <Modal title={title} onClose={() => { if (!mutation.busy) close() }}>
    <form className="account-form review-form" noValidate onSubmit={submit}>
      {decision.override && <fieldset className="review-options" disabled={mutation.busy}><legend>Keputusan</legend>
        <label className="review-check"><input type="radio" name="decision" checked={value === 'approved'}
          onChange={() => setValue('approved')} />Setujui</label>
        <label className="review-check"><input type="radio" name="decision" checked={value === 'rejected'}
          onChange={() => setValue('rejected')} />Tolak</label>
      </fieldset>}
      <TextArea id="review-note" label={decision.override ? 'Alasan ambil alih' : required ? 'Alasan penolakan' : 'Catatan'}
        required={required} value={note} onChange={event => { setNote(event.target.value); setInvalid(false) }}
        error={invalid ? 'Isi alasan keputusan.' : undefined} disabled={mutation.busy} />
      {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
      <Button type="submit" disabled={mutation.busy}>{mutation.busy ? 'Menyimpan…' : 'Simpan keputusan'}</Button>
    </form>
  </Modal>
}

function CancellationDialog({ id, approve, close, done }: { id: string; approve: boolean; close: () => void; done: () => void }) {
  const mutation = useMutation()
  return <Modal title={approve ? 'Setujui pembatalan' : 'Tolak pembatalan'} onClose={() => { if (!mutation.busy) close() }}>
    <div className="account-form">
      <p>{approve ? 'Hari cuti yang dipotong akan dikembalikan ke saldo.' : 'Cuti yang sudah disetujui tetap berlaku.'}</p>
      {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
      <Button disabled={mutation.busy} onClick={async () => {
        if (await mutation.run(() => rpc('fn_decide_leave_cancellation', { p_request: id, p_approve: approve }))) { close(); done() }
      }}>{mutation.busy ? 'Menyimpan…' : 'Simpan keputusan'}</Button>
    </div>
  </Modal>
}
