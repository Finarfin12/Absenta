import { describe, expect, it } from 'vitest'
import {
  filterCalendarEntries,
  formatHolidayCountdown,
  getNextOfficialHoliday,
  getTodayOnLeave,
  isPendingOverdue,
} from './dailySummary'

describe('dailySummary', () => {
  it('menyaring karyawan yang cuti hari ini hanya berstatus approved tanpa alasan atau lampiran', () => {
    const entries = [
      {
        employee_name: 'Budi Santoso',
        business_unit_name: 'Unit Konstruksi',
        start_date: '2026-12-30',
        end_date: '2027-01-02',
        status: 'approved',
        reason: 'Urusan keluarga rahasia',
        attachment_path: 'secret/file.pdf',
      },
      {
        employee_name: 'Siti Rahma',
        business_unit_name: 'Unit Operasional',
        start_date: '2026-12-31',
        end_date: '2026-12-31',
        status: 'pending',
      },
      {
        employee_name: 'Andi Wijaya',
        business_unit_name: 'Unit Keuangan',
        start_date: '2026-12-28',
        end_date: '2026-12-30',
        status: 'approved',
      },
      {
        employee_name: 'Dewi Lestari',
        business_unit_name: 'Unit Operasional',
        start_date: '2026-12-31',
        end_date: '2026-12-31',
        status: 'approved',
      },
    ]

    const result = getTodayOnLeave(entries, '2026-12-31')
    expect(result).toEqual([
      { employee_name: 'Budi Santoso', business_unit_name: 'Unit Konstruksi' },
      { employee_name: 'Dewi Lestari', business_unit_name: 'Unit Operasional' },
    ])
    expect(Object.keys(result[0]).sort()).toEqual(['business_unit_name', 'employee_name'])
  })

  it('mencari libur nasional atau cuti bersama terdekat dan melewati hari peringatan', () => {
    const holidays = [
      { holiday_date: '2026-12-25', name: 'Hari Natal', is_joint_leave: false, is_observance: false },
      { holiday_date: '2026-12-31', name: 'Hari Peringatan Khusus', is_joint_leave: false, is_observance: true },
      { holiday_date: '2027-01-03', name: 'Cuti Bersama Awal Tahun', is_joint_leave: true, is_observance: false },
      { holiday_date: '2027-01-01', name: 'Tahun Baru Masehi', is_joint_leave: false, is_observance: false },
    ]

    expect(getNextOfficialHoliday(holidays, '2026-12-31')).toEqual({
      holiday_date: '2027-01-01',
      name: 'Tahun Baru Masehi',
      is_joint_leave: false,
      daysUntil: 1,
    })
    expect(getNextOfficialHoliday(holidays, '2027-01-03')).toEqual({
      holiday_date: '2027-01-03',
      name: 'Cuti Bersama Awal Tahun',
      is_joint_leave: true,
      daysUntil: 0,
    })
    expect(getNextOfficialHoliday(holidays, '2027-01-04')).toBeNull()
    expect(formatHolidayCountdown(0)).toBe('Hari ini')
    expect(formatHolidayCountdown(1)).toBe('Besok')
    expect(formatHolidayCountdown(5)).toBe('5 hari lagi')
  })

  it('menyaring entri kalender berdasarkan bisnis unit dan pencarian nama tanpa membedakan huruf besar/kecil', () => {
    const entries = [
      { employee_name: 'Budi Santoso', business_unit_name: 'Unit Konstruksi' },
      { employee_name: 'Budianto Pratama', business_unit_name: 'Unit Operasional' },
      { employee_name: 'Siti Rahma', business_unit_name: 'Unit Konstruksi' },
    ]

    expect(filterCalendarEntries(entries, { unit: 'Unit Konstruksi' })).toHaveLength(2)
    expect(filterCalendarEntries(entries, { search: 'budi' })).toHaveLength(2)
    expect(filterCalendarEntries(entries, { unit: 'Unit Konstruksi', search: 'SITI' })).toEqual([
      { employee_name: 'Siti Rahma', business_unit_name: 'Unit Konstruksi' },
    ])
    expect(filterCalendarEntries(entries, { unit: '', search: '   ' })).toHaveLength(3)
  })

  it('mendeteksi pengajuan menunggu yang melewati batas jam SLA', () => {
    const base = Date.parse('2026-12-31T00:00:00Z')
    expect(isPendingOverdue('2026-12-29T00:00:00Z', base)).toBe(false)
    expect(isPendingOverdue('2026-12-28T23:59:59Z', base)).toBe(true)
    expect(isPendingOverdue('2026-12-30T12:00:00Z', base, 10)).toBe(true)
    expect(isPendingOverdue('invalid-date', base)).toBe(false)
  })
})
