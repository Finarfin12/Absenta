import { supabase } from '../../lib/account'
import type { Approver, Duration, EmployeeRole } from '../../lib/leave'
import type { LeaveStatus } from '../../lib/leave-api'

export type ReviewApproval = {
  id: string; role: Approver; status: 'pending' | 'approved' | 'rejected'; assigned_name: string
  assigned_job_title?: string | null
  acted_name: string | null; acted_at: string | null; note: string | null
  action_type: 'normal' | 'delegated' | 'hr_override' | 'gm_override' | null
  delegated: boolean; on_leave: boolean; can_decide: boolean; can_override: boolean
}

export type ReportRow = {
  request_code: string; employee_name: string; unit_name: string; start_date: string; end_date: string
  working_days: number; status: LeaveStatus
}
export type ReviewRow = ReportRow & {
  id: string; duration_type: Duration; reason: string | null; cancel_reason: string | null
  attachment_path: string | null; approvals: ReviewApproval[]; created_at?: string
}
export type Report = { rows: ReportRow[]; count: number; days: number }
export type Summary = { pending: number; on_leave_today: number; approved_days_this_month: number }
export type Person = { id: string; full_name: string }
export type Unit = { id: string; name: string; pm_employee_id: string | null; is_active: boolean }
export type Job = { id: string; name: string; requires_am_approval: boolean; default_approver_id: string | null; is_active: boolean }
export type Worker = Person & {
  employee_code: string; email: string; role: EmployeeRole; business_unit_id: string; job_title_id: string
  assigned_am_id: string | null; is_active: boolean
}
export type Holiday = { id: string; holiday_date: string; name: string; is_joint_leave: boolean; is_observance: boolean }
export type Delegation = Person & { start_date: string; end_date: string; note: string | null; active_now: boolean; eligible: boolean }

type Result<T> = { data: T | null; error: { code?: string; message: string } | null }

export function read<T>({ data, error }: Result<T>): T {
  if (error?.code === '22023' || (error?.code === '23514' && error.message.startsWith('Saldo'))) throw new Error(error.message)
  if (error?.code === '23505') throw new Error('Data dengan isian unik yang sama sudah ada.')
  if (error?.code === '42501' || error?.code === 'P0002') throw new Error('Akses atau data sudah berubah. Muat ulang halaman.')
  if (error) throw new Error('Permintaan belum terverifikasi. Muat ulang data sebelum mencoba lagi.')
  return data as T
}

export async function rpc<T>(name: string, params: Record<string, unknown> = {}, signal?: AbortSignal) {
  const request = supabase!.rpc(name, params)
  return read<T>(await (signal ? request.abortSignal(signal) : request))
}

export async function listMaster<T>(table: string, columns: string, order: string, signal: AbortSignal) {
  const result: T[] = []
  const batch = 250
  for (let offset = 0; ; offset += batch) {
    const rows = read<T[]>(await supabase!.from(table).select(columns).order(order).order('id')
      .range(offset, offset + batch - 1).abortSignal(signal).overrideTypes<T[], { merge: false }>())
    result.push(...rows)
    if (rows.length < batch) return result
  }
}

export const listUnits = (signal: AbortSignal) =>
  listMaster<Unit>('business_units', 'id,name,pm_employee_id,is_active', 'name', signal)
export const listJobs = (signal: AbortSignal) =>
  listMaster<Job>('job_titles', 'id,name,requires_am_approval,default_approver_id,is_active', 'name', signal)
export const listWorkers = (signal: AbortSignal) =>
  listMaster<Worker>('employees', 'id,employee_code,full_name,email,role,business_unit_id,job_title_id,assigned_am_id,is_active', 'full_name', signal)
export const listHolidays = (signal: AbortSignal) =>
  listMaster<Holiday>('holidays', 'id,holiday_date,name,is_joint_leave,is_observance', 'holiday_date', signal)
