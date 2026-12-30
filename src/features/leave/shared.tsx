import { useEffect, useState, type ComponentProps } from 'react'
import { Badge, Button } from '../../components/ui'
import type { Duration } from '../../lib/leave'
import { pageSize, type LeaveStatus } from '../../lib/leave-api'

export const statusLabels: Record<LeaveStatus, string> = {
  pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak',
  cancelled: 'Dibatalkan', cancel_requested: 'Menunggu pembatalan', completed: 'Selesai',
}
export const durationLabels: Record<Duration, string> = {
  full_day: 'Sehari penuh', half_day_morning: 'Setengah hari · Sesi pagi', half_day_afternoon: 'Setengah hari · Sesi siang',
}

const dayFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' })
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
const numberFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })

export const dateValue = (date: Date) => date.toISOString().slice(0, 10)
export const toDate = (date: string) => new Date(date + 'T00:00:00Z')
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date())
export const formatDay = (date: string) => dayFormat.format(toDate(date))
export const formatTime = (date: string) => dateTimeFormat.format(new Date(date))
export const formatDays = (days: number) => numberFormat.format(days) + ' hari'
export const dateRange = (start: string, end: string) => start === end ? formatDay(start) : formatDay(start) + ' – ' + formatDay(end)
export const displayStatus = (status: LeaveStatus, end: string) => status === 'approved' && end < today() ? 'completed' : status

export function StatusBadge({ status }: { status: LeaveStatus }) {
  return <Badge tone={status === 'pending' || status === 'cancel_requested' ? 'warning' : status === 'approved' ? 'success' : 'accent'}>
    {statusLabels[status]}
  </Badge>
}

export function TextArea({ label, error, id, required, ...props }: ComponentProps<'textarea'> & {
  label: string; error?: string; id: string
}) {
  return <div className="field">
    <label htmlFor={id}>{label}{required && <span className="required" aria-hidden="true"> *</span>}</label>
    <textarea {...props} id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-error' : undefined} />
    {error && <p className="field-error" id={id + '-error'}>{error}</p>}
  </div>
}

export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ key: string; attempt: number; data?: T; error?: boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, attempt, data })
    }).catch(() => {
      if (!controller.signal.aborted) setState({ key, attempt, error: true })
    })
    return () => controller.abort()
  }, [key, attempt])
  const current = state?.key === key && state.attempt === attempt ? state : undefined
  return { data: current?.data, error: current?.error, loading: !current, reload: () => setAttempt(value => value + 1) }
}

export function LoadState({ error, reload }: { error?: boolean; reload: () => void }) {
  return error ? <div className="leave-banner" role="alert">
    <p>Data belum bisa dimuat.</p><Button variant="secondary" onClick={reload}>Muat ulang</Button>
  </div> : <p role="status">Memuat data…</p>
}

export function Pagination({ page, count, change }: { page: number; count: number; change: (page: number) => void }) {
  if (page === 0 && count <= pageSize) return null
  return <nav className="leave-pages" aria-label="Halaman hasil">
    <Button variant="secondary" disabled={page === 0} onClick={() => change(page - 1)}>Sebelumnya</Button>
    <span>Halaman {page + 1}</span>
    <Button variant="secondary" disabled={count <= pageSize} onClick={() => change(page + 1)}>Berikutnya</Button>
  </nav>
}
