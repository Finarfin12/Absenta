import { describe, expect, it } from 'vitest'
import { buildCalendarIcs, calendarDataToIcsEvents } from './calendarIcs'

describe('calendarIcs', () => {
  it('menghasilkan berkas RFC 5545 valid dengan DTEND eksklusif dan CRLF', () => {
    const ics = buildCalendarIcs(
      [
        {
          uid: 'holiday-2027-01-01@absenta.id',
          summary: 'Libur Nasional: Tahun Baru, 2027; Masehi',
          startDate: '2027-01-01',
          endDate: '2027-01-01',
          description: 'Hari libur\nresmi',
        },
        {
          uid: 'leave-2027-01-04@absenta.id',
          summary: 'Cuti Tahunan',
          startDate: '2027-01-04',
          endDate: '2027-01-06',
        },
      ],
      { now: new Date('2026-12-31T00:00:00Z') },
    )

    expect(ics).toContain('BEGIN:VCALENDAR\r\n')
    expect(ics).toContain('VERSION:2.0\r\n')
    expect(ics).toContain('DTSTAMP:20261231T000000Z\r\n')
    expect(ics).toContain('DTSTART;VALUE=DATE:20270101\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20270102\r\n')
    expect(ics).toContain('SUMMARY:Libur Nasional: Tahun Baru\\, 2027\\; Masehi\r\n')
    expect(ics).toContain('DESCRIPTION:Hari libur\\nresmi\r\n')
    expect(ics).toContain('DTSTART;VALUE=DATE:20270104\r\n')
    expect(ics).toContain('DTEND;VALUE=DATE:20270107\r\n')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })

  it('hanya mengekspor libur resmi, cuti bersama, dan cuti disetujui milik sendiri', () => {
    const events = calendarDataToIcsEvents({
      holidays: [
        { date: '2027-01-01', name: 'Tahun Baru', joint: false, is_observance: false },
        { date: '2027-03-22', name: 'Cuti Bersama', joint: true, is_observance: false },
        { date: '2027-04-21', name: 'Hari Kartini', joint: false, is_observance: true },
      ],
      leaves: [
        { start: '2027-01-04', end: '2027-01-05', name: 'Saya', unit: 'IT', mine: true, duration: 'full_day', status: 'approved' },
        { start: '2027-01-07', end: '2027-01-07', name: 'Saya', unit: 'IT', mine: true, duration: 'half_day_morning', status: 'approved' },
        { start: '2027-01-08', end: '2027-01-08', name: 'Saya', unit: 'IT', mine: true, duration: 'full_day', status: 'pending' },
        { start: '2027-01-11', end: '2027-01-12', name: 'Rekan', unit: 'IT', mine: false, duration: 'full_day', status: 'approved' },
      ],
    })

    expect(events).toHaveLength(4)
    expect(events.map(event => event.summary)).toEqual([
      'Libur Nasional: Tahun Baru',
      'Cuti Bersama: Cuti Bersama',
      'Cuti Tahunan',
      'Cuti Tahunan (Sesi pagi)',
    ])
  })
})
