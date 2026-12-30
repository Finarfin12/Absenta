export type Duration = 'full_day' | 'half_day_morning' | 'half_day_afternoon'
export type EmployeeRole = 'staff' | 'am' | 'pm' | 'hr' | 'gm'
export type Approver = Exclude<EmployeeRole, 'staff'>

const dayInMilliseconds = 86_400_000

function parseDate(value: string) {
  const date = new Date(value + 'T00:00:00Z')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date)
      || date.toISOString().slice(0, 10) !== value || date.getUTCFullYear() === 0) {
    throw new Error('Tanggal tidak valid.')
  }
  return date
}

export function calculateWorkingDays(
  startDate: string,
  endDate: string,
  duration: Duration,
  holidays: ReadonlySet<string> = new Set(),
) {
  const start = parseDate(startDate)
  const end = parseDate(endDate)
  if (end < start) throw new Error('Tanggal selesai harus sama dengan atau setelah tanggal mulai.')
  if (duration !== 'full_day' && +start !== +end) throw new Error('Cuti setengah hari hanya untuk satu tanggal.')

  let days = 0
  for (let timestamp = +start; timestamp <= +end; timestamp += dayInMilliseconds) {
    const day = new Date(timestamp)
    const weekday = day.getUTCDay()
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day.toISOString().slice(0, 10))) days += 1
  }
  if (days === 0) throw new Error('Pilih rentang dengan minimal satu hari kerja.')
  return duration === 'full_day' ? days : 0.5
}

export function buildApprovalChain(role: EmployeeRole, requiresAmApproval = false) {
  const chains: Record<EmployeeRole, Approver[]> = {
    staff: requiresAmApproval ? ['am', 'pm', 'hr', 'gm'] : ['pm', 'hr', 'gm'],
    am: ['pm', 'hr', 'gm'],
    pm: ['hr', 'gm'],
    hr: [],
    gm: [],
  }
  const approvers = chains[role]
  return { approvers, isFormality: approvers.length === 0 }
}
