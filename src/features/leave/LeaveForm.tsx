import { useEffect, useRef, useState, type FormEvent } from 'react'
import { FileDown } from 'lucide-react'
import { Button, Card, InputField } from '../../components/ui'
import type { Profile } from '../../lib/account'
import { leaveDateErrors, type Duration } from '../../lib/leave'
import { LeaveError, previewLeave, saveLeave, type LeaveDates, type LeaveRequest, type Preview } from '../../lib/leave-api'
import { formatInsufficientBalanceMessage, summarizeLeavePreview } from '../../lib/leavePreview'
import { downloadLeaveReceiptPdf } from '../../lib/leaveReceiptPdf'
import { formatDays, TextArea, today } from './shared'

type FieldErrors = Partial<Record<'start' | 'end' | 'reason' | 'attachment' | 'balance' | 'submit', string>>

export function LeaveForm({ employee, profile, request }: { employee: string; profile?: Profile; request?: LeaveRequest }) {
  const [duration, setDuration] = useState<Duration>(request?.duration_type ?? 'full_day')
  const [start, setStart] = useState(request?.start_date ?? '')
  const [end, setEnd] = useState(request?.end_date ?? '')
  const [reason, setReason] = useState(request?.reason ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [keepAttachment, setKeepAttachment] = useState(!!request?.attachment_path)
  const [attempted, setAttempted] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [preview, setPreview] = useState<{ key: string; data?: Preview; error?: LeaveError }>()
  const [busy, setBusy] = useState(false)
  const [draftBusy, setDraftBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const attachmentInput = useRef<HTMLInputElement>(null)

  const last = duration === 'full_day' ? end : start
  const dateValidation = leaveDateErrors(start, last, duration, today())
  const validDates = Object.keys(dateValidation).length === 0
  const dates: LeaveDates = { p_start: start, p_end: last, p_duration: duration }
  const key = start + '/' + last + '/' + duration
  const current = key === preview?.key ? preview : undefined
  const previewSummary = current?.data ? summarizeLeavePreview(current.data) : undefined
  const years = previewSummary?.projections ?? []
  const insufficientMessage = formatInsufficientBalanceMessage(years)
  const workingDays = previewSummary?.totalDays ?? 0

  useEffect(() => {
    if (!validDates) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      previewLeave({ p_start: start, p_end: last, p_duration: duration }, request?.id ?? null, controller.signal)
        .then(data => { if (!controller.signal.aborted) setPreview({ key, data }) })
        .catch(error => { if (!controller.signal.aborted) setPreview({ key, error }) })
    }, 180)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [validDates, start, last, duration, key, request?.id])

  function focusError() {
    requestAnimationFrame(() => {
      form.current?.querySelector<HTMLElement>('[aria-invalid=true], [data-form-error]')?.focus()
    })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || uncertain) return
    const issues: FieldErrors = { ...dateValidation }
    if (!reason.trim()) issues.reason = 'Isi alasan cuti.'
    if (current?.error?.field === 'date') issues.start = current.error.message
    if (insufficientMessage) issues.balance = insufficientMessage
    setAttempted(true)
    setErrors(issues)
    if (Object.keys(issues).length) { focusError(); return }

    setBusy(true)
    try {
      const id = await saveLeave(dates, reason, employee, file, keepAttachment, request)
      window.location.hash = '#/cuti-saya/' + id
    } catch (error) {
      if (error instanceof LeaveError && error.confirmed) {
        const field = error.field === 'date' ? 'start' : error.field ?? 'submit'
        setErrors({ [field]: error.message })
      } else {
        setUncertain(true)
        setErrors({ submit: 'Hasil penyimpanan belum dikonfirmasi. Periksa Cuti saya sebelum mengajukan kembali.' })
      }
      focusError()
    } finally { setBusy(false) }
  }

  function clearDates() {
    setErrors(previous => ({ ...previous, start: undefined, end: undefined, balance: undefined }))
  }

  async function downloadDraftPdf() {
    if (!previewSummary || draftBusy) return
    setErrors(previous => ({ ...previous, submit: undefined }))
    setDraftBusy(true)
    try {
      await downloadLeaveReceiptPdf({
        request_code: request?.request_code ?? 'DRAF',
        status: 'draft',
        employee_name: profile?.full_name ?? 'Karyawan',
        employee_code: profile?.employee_code ?? null,
        business_unit_name: profile?.business_units?.name ?? null,
        start_date: start,
        end_date: last,
        duration_type: duration,
        working_days: workingDays,
        reason: reason.trim() || null,
        approvals: [],
      })
    } catch {
      setErrors(previous => ({ ...previous, submit: 'Draf PDF belum bisa diunduh.' }))
    } finally {
      setDraftBusy(false)
    }
  }

  const returnTo = request ? '#/cuti-saya/' + request.id : '#/beranda'
  return <>
    <div className="leave-heading"><div><h1>{request ? 'Ubah pengajuan' : 'Ajukan cuti'}</h1><p>Cuti Tahunan</p></div></div>
    <form className="leave-form-layout" noValidate ref={form} onSubmit={submit}>
      <Card className="leave-form-card" aria-label="Form cuti tahunan">
        <fieldset className="duration-options">
          <legend>Durasi <span className="required" aria-hidden="true">*</span></legend>
          <label><input type="radio" name="duration" checked={duration === 'full_day'} onChange={() => { clearDates(); setDuration('full_day') }} />Sehari penuh</label>
          <label><input type="radio" name="duration" checked={duration !== 'full_day'} onChange={() => { clearDates(); setDuration('half_day_morning') }} />Setengah hari</label>
        </fieldset>
        {duration !== 'full_day' && <div className="field">
          <label htmlFor="leave-session">Sesi <span className="required" aria-hidden="true">*</span></label>
          <select id="leave-session" required value={duration} onChange={event => { clearDates(); setDuration(event.target.value as Duration) }}>
            <option value="half_day_morning">Sesi pagi</option><option value="half_day_afternoon">Sesi siang</option>
          </select>
        </div>}
        <div className="leave-date-fields">
          <InputField label={duration === 'full_day' ? 'Tanggal mulai' : 'Tanggal cuti'} type="date" required min={today()} value={start}
            error={attempted ? errors.start ?? dateValidation.start : undefined}
            onChange={event => { clearDates(); setStart(event.target.value) }} />
          {duration === 'full_day' && <InputField label="Tanggal selesai" type="date" required min={start || today()} value={end}
            error={attempted ? errors.end ?? dateValidation.end : undefined} onChange={event => { clearDates(); setEnd(event.target.value) }} />}
        </div>
        <TextArea label="Alasan" id="leave-reason" required rows={4} value={reason}
          error={errors.reason && !reason.trim() ? errors.reason : undefined} onChange={event => setReason(event.target.value)} />
        <div>
          {request?.attachment_path && keepAttachment && <div className="attachment-current">
            <span>Lampiran tersimpan</span><Button variant="secondary" onClick={() => setKeepAttachment(false)}>Lepas lampiran</Button>
          </div>}
          {request?.attachment_path && !keepAttachment && <Button variant="secondary" onClick={() => setKeepAttachment(true)}>Pertahankan lampiran</Button>}
          <div className="field">
            <span id="attachment-label" className="field-caption">Lampiran</span>
            <div className="attachment-picker">
              <input id="leave-attachment" className="sr-only" ref={attachmentInput} type="file"
                accept="application/pdf,image/jpeg,image/png" aria-labelledby="attachment-label"
                aria-describedby={errors.attachment ? 'attachment-hint attachment-error' : 'attachment-hint'}
                aria-invalid={errors.attachment ? true : undefined}
                onChange={event => {
                  setFile(event.target.files?.[0] ?? null)
                  setErrors(previous => ({ ...previous, attachment: undefined }))
                }} />
              <label className="button button-secondary" htmlFor="leave-attachment">Pilih file</label>
              {file && <>
                <span>{file.name}</span>
                <Button variant="secondary" onClick={() => {
                  if (attachmentInput.current) attachmentInput.current.value = ''
                  setFile(null)
                  setErrors(previous => ({ ...previous, attachment: undefined }))
                }}>Lepas file</Button>
              </>}
            </div>
            {errors.attachment && <p className="field-error" id="attachment-error">{errors.attachment}</p>}
          </div>
          <p id="attachment-hint" className="field-hint">PDF, JPG, atau PNG · Maksimal 5 MB</p>
        </div>
      </Card>
      <Card className="leave-form-card leave-summary" aria-labelledby="leave-summary-title">
        <h2 id="leave-summary-title">Ringkasan pengajuan</h2>
        <div aria-live="polite">
          {previewSummary ? <div className="leave-preview-box">
            <dl className="leave-summary-totals">
              <div><dt>Hari kerja terpotong</dt><dd>{formatDays(workingDays)}</dd></div>
              {years.map(year => <div key={year.year}><dt>Sisa saldo {year.year} setelah disetujui</dt>
                <dd>{formatDays(year.projectedRemaining)}</dd></div>)}
            </dl>
            {insufficientMessage && !errors.balance && <p className="field-error" role="status">{insufficientMessage}</p>}
            {previewSummary.conflictNames.length > 0 && <div className="leave-preview-conflict">
              <strong>Rekan satu unit sedang cuti</strong>
              <p>{previewSummary.conflictNames.join(', ')}.</p>
            </div>}
          </div> : <p>{current?.error ? 'Ringkasan belum tersedia.' : validDates ? 'Menghitung hari kerja…' : 'Pilih tanggal untuk menghitung hari kerja dan saldo.'}</p>}
        </div>
        {errors.balance && <p className="field-error" tabIndex={-1} data-form-error>{errors.balance}</p>}
        {errors.submit && <p className="field-error" role="alert" tabIndex={-1} data-form-error>{errors.submit}</p>}
        <div className="form-actions">
          {uncertain ? <a className="button button-primary" href="#/cuti-saya">Buka Cuti saya</a>
            : <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : request ? 'Simpan perubahan' : 'Kirim pengajuan'}</Button>}
          {previewSummary && (
            <Button variant="secondary" disabled={draftBusy} onClick={() => void downloadDraftPdf()}>
              <FileDown size={17} aria-hidden="true" />{draftBusy ? 'Menyiapkan PDF…' : 'Unduh draf PDF'}
            </Button>
          )}
          <a className="button button-secondary" href={returnTo}>Kembali</a>
        </div>
      </Card>
    </form>
  </>
}
