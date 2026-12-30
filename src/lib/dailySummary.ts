export type SummaryLeaveEntry = {
  employee_name: string
  business_unit_name: string | null
  start_date: string
  end_date: string
  status: string
}

export type TodayOnLeavePerson = {
  employee_name: string
  business_unit_name: string | null
}

export type SummaryHoliday = {
  holiday_date: string
  name: string
  is_joint_leave: boolean
  is_observance: boolean
}

export type NextOfficialHoliday = {
  holiday_date: string
  name: string
  is_joint_leave: boolean
  daysUntil: number
}

export type CalendarFilter = {
  unit?: string
  search?: string
}

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

function utcDayTimestamp(isoDate: string): number {
  return Date.parse(isoDate.slice(0, 10) + 'T00:00:00Z')
}

export function getTodayOnLeave(entries: readonly SummaryLeaveEntry[], todayIso: string): TodayOnLeavePerson[] {
  const seen = new Set<string>()
  const result: TodayOnLeavePerson[] = []
  for (const entry of entries) {
    if (entry.status !== 'approved') continue
    if (entry.start_date > todayIso || entry.end_date < todayIso) continue
    const key = entry.employee_name + '\0' + (entry.business_unit_name ?? '')
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      employee_name: entry.employee_name,
      business_unit_name: entry.business_unit_name ?? null,
    })
  }
  return result.sort((a, b) => a.employee_name.localeCompare(b.employee_name, 'id'))
}

export function getNextOfficialHoliday(
  holidays: readonly SummaryHoliday[],
  todayIso: string,
): NextOfficialHoliday | null {
  const todayTs = utcDayTimestamp(todayIso)
  if (!Number.isFinite(todayTs)) return null

  const upcoming = holidays
    .filter(item => !item.is_observance && item.holiday_date >= todayIso)
    .sort((a, b) => a.holiday_date.localeCompare(b.holiday_date))

  const next = upcoming[0]
  if (!next) return null

  const nextTs = utcDayTimestamp(next.holiday_date)
  if (!Number.isFinite(nextTs)) return null

  return {
    holiday_date: next.holiday_date,
    name: next.name,
    is_joint_leave: Boolean(next.is_joint_leave),
    daysUntil: Math.round((nextTs - todayTs) / DAY_MS),
  }
}

export function filterCalendarEntries<T extends { employee_name: string; business_unit_name: string | null }>(
  entries: readonly T[],
  filter: CalendarFilter,
): T[] {
  const unitFilter = (filter.unit ?? '').trim()
  const searchFilter = (filter.search ?? '').trim().toLowerCase()

  return entries.filter(entry => {
    if (unitFilter && (entry.business_unit_name ?? '') !== unitFilter) return false
    if (searchFilter && !entry.employee_name.toLowerCase().includes(searchFilter)) return false
    return true
  })
}

export function isPendingOverdue(createdAtIso: string, nowMs: number, thresholdHours = 48): boolean {
  const createdMs = Date.parse(createdAtIso)
  if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs)) return false
  return nowMs - createdMs > thresholdHours * HOUR_MS
}

export function formatHolidayCountdown(daysUntil: number): string {
  if (daysUntil <= 0) return 'Hari ini'
  if (daysUntil === 1) return 'Besok'
  return `${daysUntil} hari lagi`
}
