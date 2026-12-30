import { describe, expect, it, vi } from 'vitest'
import {
  GOOGLE_ID_HOLIDAY_ICAL_URL,
  classifyIndonesianHoliday,
  fetchHolidaysWithFallback,
  nagerDateHolidayUrl,
  parseGoogleHolidayIcs,
  parseNagerHolidays,
  planHolidaySync,
  unfoldIcalLines,
  validateSyncYear,
} from './holidaySyncParser'
import { formatSyncSummary } from './holidaySync'

const sampleIcs = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20270101',
  'SUMMARY:Tahun Baru 2027 Masehi',
  'DESCRIPTION:Public holiday',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20270312',
  'SUMMARY:Cuti Bersama Hari Suci',
  ' Nyepi (Tahun Baru Saka 1949)',
  'DESCRIPTION:Public holiday',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20270421',
  'SUMMARY:Hari Kartini',
  'DESCRIPTION:Observance\\nTo hide observances\\, go to Google Calendar Settings',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20270501',
  'SUMMARY:Hari Buruh Internasional',
  'DESCRIPTION:Hari libur nasional',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20271028',
  'SUMMARY:Hari Sumpah Pemuda',
  'DESCRIPTION:Hari peringatan',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'DTSTART;VALUE=DATE:20261225',
  'SUMMARY:Hari Raya Natal',
  'DESCRIPTION:Public holiday',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n')

describe('holidaySyncParser', () => {
  it('validates year strictly within 2024..2035', () => {
    expect(validateSyncYear(2024)).toBe(2024)
    expect(validateSyncYear(2027)).toBe(2027)
    expect(validateSyncYear(2035)).toBe(2035)
    expect(validateSyncYear(2023)).toBeNull()
    expect(validateSyncYear(2036)).toBeNull()
    expect(validateSyncYear(2027.5)).toBeNull()
    expect(validateSyncYear('2027')).toBeNull()
  })

  it('unfolds RFC 5545 folded lines correctly', () => {
    const lines = unfoldIcalLines('SUMMARY:Cuti Bersama\r\n Idul Fitri\r\n\t1448 H')
    expect(lines).toEqual(['SUMMARY:Cuti BersamaIdul Fitri1448 H'])
  })

  it('classifies Libur Nasional, Cuti Bersama, and Hari Peringatan without violating exclusive constraint', () => {
    expect(classifyIndonesianHoliday('Tahun Baru Masehi', 'Public holiday')).toEqual({
      is_joint_leave: false,
      is_observance: false,
    })
    expect(classifyIndonesianHoliday('Cuti Bersama Idul Fitri', 'Public holiday')).toEqual({
      is_joint_leave: true,
      is_observance: false,
    })
    expect(classifyIndonesianHoliday('Cuti Bersama Khusus', 'Observance')).toEqual({
      is_joint_leave: true,
      is_observance: false,
    })
    expect(classifyIndonesianHoliday('Hari Kartini', 'Observance')).toEqual({
      is_joint_leave: false,
      is_observance: true,
    })
    expect(classifyIndonesianHoliday('Hari Pahlawan', 'Hari peringatan')).toEqual({
      is_joint_leave: false,
      is_observance: true,
    })
    expect(classifyIndonesianHoliday('Hari Buruh', 'Observance and Public holiday')).toEqual({
      is_joint_leave: false,
      is_observance: false,
    })
  })

  it('parses Google iCal for requested year including folded lines and categories', () => {
    const parsed = parseGoogleHolidayIcs(sampleIcs, 2027)
    expect(parsed).toEqual([
      { holiday_date: '2027-01-01', name: 'Tahun Baru 2027 Masehi', is_joint_leave: false, is_observance: false },
      { holiday_date: '2027-03-12', name: 'Cuti Bersama Hari SuciNyepi (Tahun Baru Saka 1949)', is_joint_leave: true, is_observance: false },
      { holiday_date: '2027-04-21', name: 'Hari Kartini', is_joint_leave: false, is_observance: true },
      { holiday_date: '2027-05-01', name: 'Hari Buruh Internasional', is_joint_leave: false, is_observance: false },
      { holiday_date: '2027-10-28', name: 'Hari Sumpah Pemuda', is_joint_leave: false, is_observance: true },
    ])
    for (const item of parsed) {
      expect(item.is_joint_leave && item.is_observance).toBe(false)
    }
  })

  it('parses Nager.Date payload as national holidays only', () => {
    const parsed = parseNagerHolidays([
      { date: '2027-01-01', localName: 'Tahun Baru Masehi', name: "New Year's Day" },
      { date: '2027-08-17', localName: '', name: 'Independence Day' },
      { date: '2026-12-25', localName: 'Natal', name: 'Christmas' },
    ], 2027)
    expect(parsed).toEqual([
      { holiday_date: '2027-01-01', name: 'Tahun Baru Masehi', is_joint_leave: false, is_observance: false },
      { holiday_date: '2027-08-17', name: 'Independence Day', is_joint_leave: false, is_observance: false },
    ])
  })

  it('falls back to Nager.Date when Google iCal fails or returns empty', async () => {
    const mockFetch = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ date: '2027-08-17', localName: 'Hari Kemerdekaan RI', name: 'Independence Day' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )

    const result = await fetchHolidaysWithFallback(2027, mockFetch)
    expect(mockFetch).toHaveBeenNthCalledWith(1, GOOGLE_ID_HOLIDAY_ICAL_URL, expect.any(Object))
    expect(mockFetch).toHaveBeenNthCalledWith(2, nagerDateHolidayUrl(2027), expect.any(Object))
    expect(result).toEqual({
      source: 'nager_date',
      items: [{ holiday_date: '2027-08-17', name: 'Hari Kemerdekaan RI', is_joint_leave: false, is_observance: false }],
    })
  })

  it('plans safe upsert without deleting existing custom company holidays', () => {
    const fetched = [
      { holiday_date: '2027-01-01', name: 'Tahun Baru Masehi', is_joint_leave: false, is_observance: false },
      { holiday_date: '2027-04-21', name: 'Hari Kartini', is_joint_leave: false, is_observance: true },
      { holiday_date: '2027-05-01', name: 'Hari Buruh Internasional', is_joint_leave: false, is_observance: false },
    ]
    const existing = [
      { holiday_date: '2027-01-01', name: 'Tahun Baru Masehi', is_joint_leave: false, is_observance: false },
      { holiday_date: '2027-04-21', name: 'Kartini', is_joint_leave: false, is_observance: true },
      { holiday_date: '2027-09-09', name: 'Ulang Tahun Perusahaan', is_joint_leave: false, is_observance: false },
    ]
    const plan = planHolidaySync(fetched, existing)
    expect(plan.toInsert).toEqual([fetched[2]])
    expect(plan.toUpdate).toEqual([fetched[1]])
    expect(plan.unchanged).toBe(1)
    expect(formatSyncSummary({
      inserted: plan.toInsert.length,
      updated: plan.toUpdate.length,
      unchanged: plan.unchanged,
    })).toBe('1 ditambah, 1 diperbarui, 1 tidak berubah')
  })
})
