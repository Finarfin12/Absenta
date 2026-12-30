export type HolidaySyncSource = 'google_ical' | 'nager_date'

export type ParsedHoliday = {
  holiday_date: string
  name: string
  is_joint_leave: boolean
  is_observance: boolean
}

export type ExistingHoliday = {
  id?: string
  holiday_date: string
  name: string
  is_joint_leave: boolean
  is_observance: boolean
}

export type HolidaySyncPlan = {
  toInsert: ParsedHoliday[]
  toUpdate: ParsedHoliday[]
  unchanged: number
}

export type HolidaySyncResult = {
  year: number
  source: HolidaySyncSource
  total_fetched: number
  inserted: number
  updated: number
  unchanged: number
  items: ParsedHoliday[]
}

export const MIN_SYNC_YEAR = 2024
export const MAX_SYNC_YEAR = 2035

export const GOOGLE_ID_HOLIDAY_ICAL_URL =
  'https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics'

export function nagerDateHolidayUrl(year: number): string {
  return `https://date.nager.at/api/v3/PublicHolidays/${year}/ID`
}

export function validateSyncYear(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) return null
  if (value < MIN_SYNC_YEAR || value > MAX_SYNC_YEAR) return null
  return value
}

export function unfoldIcalLines(icsText: string): string[] {
  const rawLines = icsText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const unfolded: string[] = []
  for (const line of rawLines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1)
    } else {
      unfolded.push(line)
    }
  }
  return unfolded
}

export function unescapeIcalText(value: string): string {
  let result = ''
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\' && i + 1 < value.length) {
      const next = value[i + 1]
      if (next === 'n' || next === 'N') {
        result += ' '
      } else if (next === ',' || next === ';' || next === '\\') {
        result += next
      } else {
        result += next
      }
      i++
    } else {
      result += value[i]
    }
  }
  return result.replace(/\s+/g, ' ').trim()
}

export function classifyIndonesianHoliday(
  name: string,
  description = '',
): { is_joint_leave: boolean; is_observance: boolean } {
  const normalizedName = name.toLowerCase()
  if (normalizedName.includes('cuti bersama')) {
    return { is_joint_leave: true, is_observance: false }
  }
  const normalizedDesc = description.toLowerCase()
  const isObservanceDesc = normalizedDesc.includes('observance') || normalizedDesc.includes('hari peringatan')
  const isPublicHolidayDesc = normalizedDesc.includes('public holiday') || normalizedDesc.includes('hari libur nasional')
  if (isObservanceDesc && !isPublicHolidayDesc) {
    return { is_joint_leave: false, is_observance: true }
  }
  return { is_joint_leave: false, is_observance: false }
}

function categoryPriority(item: ParsedHoliday): number {
  if (item.is_joint_leave) return 2
  if (!item.is_observance) return 3
  return 1
}

function parseIcalDate(rawValue: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(rawValue.trim())
  if (!match) return null
  const [, year, month, day] = match
  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const check = new Date(Date.UTC(y, m - 1, d))
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null
  }
  return `${year}-${month}-${day}`
}

function splitPropertyLine(line: string): { key: string; value: string } | null {
  const colonIndex = line.indexOf(':')
  if (colonIndex <= 0) return null
  const left = line.slice(0, colonIndex)
  const semiIndex = left.indexOf(';')
  const key = (semiIndex === -1 ? left : left.slice(0, semiIndex)).trim().toUpperCase()
  const value = line.slice(colonIndex + 1)
  return { key, value }
}

function mergeByDate(items: ParsedHoliday[]): ParsedHoliday[] {
  const byDate = new Map<string, ParsedHoliday>()
  for (const item of items) {
    const existing = byDate.get(item.holiday_date)
    if (!existing) {
      byDate.set(item.holiday_date, item)
      continue
    }
    if (categoryPriority(item) > categoryPriority(existing)) {
      byDate.set(item.holiday_date, item)
    }
  }
  return [...byDate.values()].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date))
}

export function parseGoogleHolidayIcs(icsText: string, year: number): ParsedHoliday[] {
  const lines = unfoldIcalLines(icsText)
  const yearPrefix = `${year}-`
  const collected: ParsedHoliday[] = []
  let inEvent = false
  let dtStart = ''
  let summary = ''
  let description = ''

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true
      dtStart = ''
      summary = ''
      description = ''
      continue
    }
    if (trimmed === 'END:VEVENT') {
      if (inEvent && dtStart && summary) {
        const holidayDate = parseIcalDate(dtStart)
        const name = unescapeIcalText(summary)
        const desc = unescapeIcalText(description)
        if (holidayDate && holidayDate.startsWith(yearPrefix) && name) {
          const { is_joint_leave, is_observance } = classifyIndonesianHoliday(name, desc)
          collected.push({
            holiday_date: holidayDate,
            name,
            is_joint_leave,
            is_observance: is_joint_leave ? false : is_observance,
          })
        }
      }
      inEvent = false
      continue
    }
    if (!inEvent) continue
    const prop = splitPropertyLine(line)
    if (!prop) continue
    if (prop.key === 'DTSTART' && !dtStart) dtStart = prop.value
    else if (prop.key === 'SUMMARY' && !summary) summary = prop.value
    else if (prop.key === 'DESCRIPTION' && !description) description = prop.value
  }

  return mergeByDate(collected)
}

export function parseNagerHolidays(payload: unknown, year: number): ParsedHoliday[] {
  if (!Array.isArray(payload)) return []
  const yearPrefix = `${year}-`
  const collected: ParsedHoliday[] = []

  for (const entry of payload) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const rawDate = typeof record.date === 'string' ? record.date.trim() : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !rawDate.startsWith(yearPrefix)) continue
    const localName = typeof record.localName === 'string' ? record.localName.trim() : ''
    const fallbackName = typeof record.name === 'string' ? record.name.trim() : ''
    const name = (localName || fallbackName).replace(/\s+/g, ' ').trim()
    if (!name) continue
    collected.push({
      holiday_date: rawDate,
      name,
      is_joint_leave: false,
      is_observance: false,
    })
  }

  return mergeByDate(collected)
}

export function planHolidaySync(
  fetched: ParsedHoliday[],
  existing: ExistingHoliday[],
): HolidaySyncPlan {
  const existingMap = new Map<string, ExistingHoliday>()
  for (const row of existing) {
    existingMap.set(row.holiday_date, row)
  }

  const toInsert: ParsedHoliday[] = []
  const toUpdate: ParsedHoliday[] = []
  let unchanged = 0

  for (const item of fetched) {
    const safeItem: ParsedHoliday = {
      holiday_date: item.holiday_date,
      name: item.name.trim(),
      is_joint_leave: item.is_joint_leave,
      is_observance: item.is_joint_leave ? false : item.is_observance,
    }
    const current = existingMap.get(safeItem.holiday_date)
    if (!current) {
      toInsert.push(safeItem)
      continue
    }
    const isSame =
      current.name.trim() === safeItem.name &&
      current.is_joint_leave === safeItem.is_joint_leave &&
      current.is_observance === safeItem.is_observance
    if (isSame) {
      unchanged += 1
    } else {
      toUpdate.push(safeItem)
    }
  }

  return { toInsert, toUpdate, unchanged }
}

export async function fetchHolidaysWithFallback(
  year: number,
  fetcher: typeof fetch = fetch,
): Promise<{ source: HolidaySyncSource; items: ParsedHoliday[] }> {
  try {
    const icalResponse = await fetcher(GOOGLE_ID_HOLIDAY_ICAL_URL, {
      headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.8' },
      signal: AbortSignal.timeout(10000),
    })
    if (icalResponse.ok) {
      const icsText = await icalResponse.text()
      const items = parseGoogleHolidayIcs(icsText, year)
      if (items.length > 0) {
        return { source: 'google_ical', items }
      }
    }
  } catch {
    // Fallback to Nager.Date below
  }

  try {
    const nagerResponse = await fetcher(nagerDateHolidayUrl(year), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    })
    if (nagerResponse.ok) {
      const payload = await nagerResponse.json()
      const items = parseNagerHolidays(payload, year)
      if (items.length > 0) {
        return { source: 'nager_date', items }
      }
    }
  } catch {
    // Handled below
  }

  throw new Error(`Data libur nasional tahun ${year} belum berhasil diambil dari sumber kalender.`)
}
