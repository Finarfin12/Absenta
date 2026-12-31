import { supabase, type Balance } from './account'
import type { Approver, Duration } from './leave'

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'cancel_requested' | 'completed'
export type LeaveRequest = {
  id: string
  request_code: string
  start_date: string
  end_date: string
  duration_type: Duration
  working_days: number
  reason: string
  attachment_path: string | null
  cancel_reason: string | null
  status: LeaveStatus
  created_at: string
  updated_at: string
}
export type Approval = {
  approver_role: Approver
  sequence_order: number
  status: 'pending' | 'approved' | 'rejected'
  acted_at: string | null
  note: string | null
}
export type Scope = 'all' | 'unit' | 'mine'
export type CalendarLeave = {
  start: string
  end: string
  name: string
  unit: string | null
  mine: boolean
  duration: Duration
  status: 'pending' | 'approved'
}
export type CalendarData = {
  holidays: { date: string; name: string; joint: boolean; is_observance: boolean }[]
  leaves: CalendarLeave[]
}
export type LeaveDates = { p_start: string; p_end: string; p_duration: Duration }
export type Preview = { years: { year: number; days: number; available: number }[]; conflicts: string[] }
export type LedgerEntry = {
  id: number
  entry_type: 'annual_quota' | 'leave_deduction' | 'cancel_refund' | 'hr_adjustment'
  delta_days: number
  balance_after: number
  description: string
  created_at: string
}

const requestFields = 'id,request_code,start_date,end_date,duration_type,working_days,reason,attachment_path,cancel_reason,status,created_at,updated_at'
export const leaveBucket = 'leave-attachments'
export const attachmentTypes: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }
export const attachmentLimit = 5 * 1024 * 1024
export const pageSize = 25

export class LeaveError extends Error {
  constructor(message: string, readonly field?: 'date' | 'reason' | 'attachment' | 'balance', readonly confirmed = false) {
    super(message)
  }
}

function reject(error: { code?: string; message: string }) {
  if (error.code === '23514' && error.message.startsWith('Saldo')) {
    throw new LeaveError('Saldo cuti tahunan tidak mencukupi.', 'balance', true)
  }
  if (error.code === '22023') {
    if (/tanggal|hari kerja|Durasi/.test(error.message)) throw new LeaveError(error.message, 'date', true)
    if (/alasan/.test(error.message)) throw new LeaveError(error.message, 'reason', true)
    if (/lampiran/i.test(error.message)) throw new LeaveError(error.message, 'attachment', true)
    throw new LeaveError(error.message, undefined, true)
  }
  if (error.code === '42501' || error.code === 'P0002') {
    throw new LeaveError('Akses atau pengajuan sudah berubah. Muat ulang halaman.', undefined, true)
  }
  throw new LeaveError('Layanan cuti belum bisa dijangkau.')
}

export async function fetchCalendar(start: string, end: string, scope: Scope, signal: AbortSignal) {
  const { data, error } = await supabase!.rpc('fn_leave_calendar', { p_start: start, p_end: end, p_scope: scope })
    .abortSignal(signal)
  if (error) reject(error)
  return data as CalendarData
}

export async function previewLeave(dates: LeaveDates, request: string | null, signal: AbortSignal) {
  const { data, error } = await supabase!.rpc('fn_preview_leave', { ...dates, p_request: request })
    .abortSignal(signal)
  if (error) reject(error)
  return data as Preview
}

export async function listRequests(employee: string, page: number, signal: AbortSignal, status?: LeaveStatus | null) {
  let query = supabase!.from('leave_requests').select(
    'id,request_code,start_date,end_date,duration_type,working_days,status',
  ).eq('employee_id', employee)
  if (status) query = query.eq('status', status)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(page * pageSize, (page + 1) * pageSize).abortSignal(signal)
    .overrideTypes<Pick<LeaveRequest, 'id' | 'request_code' | 'start_date' | 'end_date' | 'duration_type' | 'working_days' | 'status'>[], { merge: false }>()
  if (error) reject(error)
  return data!
}

export async function getRequest(employee: string, id: string, signal: AbortSignal) {
  const { data, error } = await supabase!.from('leave_requests').select(requestFields + ',leave_approvals(approver_role,sequence_order,status,acted_at,note)')
    .eq('employee_id', employee).eq('id', id).abortSignal(signal).maybeSingle()
    .overrideTypes<LeaveRequest & { leave_approvals: Approval[] }, { merge: false }>()
  if (error) reject(error)
  return data
}

async function uploadAttachment(employee: string, file: File) {
  const extension = attachmentTypes[file.type]
  if (!extension || !file.size || file.size > attachmentLimit) {
    throw new LeaveError('Pilih PDF, JPG, atau PNG dengan ukuran maksimal 5 MB.', 'attachment', true)
  }
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const signatures = { pdf: [37, 80, 68, 70, 45], jpg: [255, 216, 255], png: [137, 80, 78, 71, 13, 10, 26, 10] }
  if (!signatures[extension as keyof typeof signatures].every((byte, index) => header[index] === byte)) {
    throw new LeaveError('Isi file harus sesuai dengan tipe PDF, JPG, atau PNG.', 'attachment', true)
  }
  const path = employee + '/' + crypto.randomUUID() + '.' + extension
  const { error } = await supabase!.storage.from(leaveBucket).upload(path, file, { contentType: file.type })
  if (error) throw new LeaveError('Lampiran gagal diunggah. Coba lagi.', 'attachment', true)
  return path
}

export async function saveLeave(dates: LeaveDates, reason: string, employee: string,
  file: File | null, keepAttachment: boolean, request?: LeaveRequest) {
  const uploaded = file ? await uploadAttachment(employee, file) : null
  const args = { ...dates, p_reason: reason, p_attachment_path: uploaded ?? (keepAttachment ? request?.attachment_path ?? null : null) }
  try {
    const { data, error } = request
      ? await supabase!.rpc('fn_update_leave', { ...args, p_request: request.id, p_updated_at: request.updated_at })
      : await supabase!.rpc('fn_submit_leave', args)
    if (error) reject(error)
    return data as string
  } catch (error) {
    // Preserve the file if the request could already have committed.
    if (uploaded && error instanceof LeaveError && error.confirmed) {
      await supabase!.storage.from(leaveBucket).remove([uploaded])
    }
    throw error
  }
}

export async function cancelLeave(id: string, reason: string) {
  const { error } = await supabase!.rpc('fn_request_leave_cancellation', { p_request: id, p_reason: reason.trim() || null })
  if (error) reject(error)
}

export async function fetchBalance(employee: string, year: number, page: number, signal: AbortSignal) {
  const [balance, entries] = await Promise.all([
    supabase!.rpc('fn_leave_balance', { p_year: year }).abortSignal(signal),
    supabase!.from('leave_balance_ledger').select('id,entry_type,delta_days,balance_after,description,created_at')
      .eq('employee_id', employee).eq('year', year).order('id', { ascending: false })
      .range(page * pageSize, (page + 1) * pageSize).abortSignal(signal).overrideTypes<LedgerEntry[], { merge: false }>(),
  ])
  if (balance.error) reject(balance.error)
  if (entries.error) reject(entries.error)
  return { balance: balance.data as Balance, entries: entries.data! }
}
