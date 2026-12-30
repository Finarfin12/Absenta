import type { CalendarData } from './leave-api'

export type IcsEvent = {
  uid: string
  summary: string
  startDate: string
  endDate: string
  description?: string
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replaceAll('\r\n', '\\n')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\n')
}

function compactDate(isoDate: string): string {
  return isoDate.slice(0, 10).replaceAll('-', '')
}

function addOneDay(isoDate: string): string {
  const date = new Date(isoDate.slice(0, 10) + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

function formatUtcStamp(date: Date): string {
  return date.toISOString().replaceAll('-', '').replaceAll(':', '').replace(/\.\d{3}Z$/, 'Z')
}

export function buildCalendarIcs(
  events: readonly IcsEvent[],
  options?: { calendarName?: string; now?: Date },
): string {
  const calendarName = options?.calendarName ?? 'Absenta - Jadwal Libur & Cuti'
  const dtStamp = formatUtcStamp(options?.now ?? new Date())
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Absenta//Kalender Cuti//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ]

  for (const event of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(event.endDate)) {
      continue
    }
    const endExclusive = addOneDay(event.endDate < event.startDate ? event.startDate : event.endDate)
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${escapeIcsText(event.uid)}`)
    lines.push(`DTSTAMP:${dtStamp}`)
    lines.push(`DTSTART;VALUE=DATE:${compactDate(event.startDate)}`)
    lines.push(`DTEND;VALUE=DATE:${compactDate(endExclusive)}`)
    lines.push(`SUMMARY:${escapeIcsText(event.summary)}`)
    if (event.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`)
    }
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

export function calendarDataToIcsEvents(data: CalendarData): IcsEvent[] {
  const events: IcsEvent[] = []

  for (const holiday of data.holidays) {
    if (holiday.is_observance) continue
    const label = holiday.joint ? 'Cuti Bersama' : 'Libur Nasional'
    events.push({
      uid: `holiday-${holiday.date}@absenta.id`,
      summary: `${label}: ${holiday.name}`,
      startDate: holiday.date,
      endDate: holiday.date,
      description: label,
    })
  }

  data.leaves.forEach((leave, index) => {
    if (!leave.mine || leave.status !== 'approved') return
    const suffix = leave.duration === 'half_day_morning'
      ? ' (Sesi pagi)'
      : leave.duration === 'half_day_afternoon'
        ? ' (Sesi siang)'
        : ''
    events.push({
      uid: `leave-${leave.start}-${leave.end}-${index}@absenta.id`,
      summary: `Cuti Tahunan${suffix}`,
      startDate: leave.start,
      endDate: leave.end,
      description: 'Cuti tahunan yang telah disetujui.',
    })
  })

  return events
}
