import { describe, expect, it } from 'vitest'
import { buildApprovalChain, calculateWorkingDays, type Approver, type EmployeeRole } from './leave'

describe('hari kerja', () => {
  it('melewati akhir pekan dan hari libur, termasuk libur di akhir pekan', () => {
    const holidays = new Set(['2027-01-23', '2027-01-25'])
    expect(calculateWorkingDays('2027-01-22', '2027-01-26', 'full_day', holidays)).toBe(2)
  })
  it('menghitung rentang lintas tahun secara inklusif', () => {
    expect(calculateWorkingDays('2026-12-31', '2027-01-04', 'full_day')).toBe(3)
  })
  it('menolak rentang tanggal terbalik', () => {
    expect(() => calculateWorkingDays('2027-01-25', '2027-01-22', 'full_day')).toThrow(/Tanggal selesai/)
  })
  it('menolak rentang tanpa hari kerja', () => {
    expect(() => calculateWorkingDays('2027-01-23', '2027-01-24', 'full_day')).toThrow(/hari kerja/)
  })
  it('menolak tanggal yang dinormalisasi otomatis oleh JavaScript', () => {
    expect(() => calculateWorkingDays('2027-02-29', '2027-03-01', 'full_day')).toThrow(/tidak valid/)
  })
})

describe('setengah hari', () => {
  it.each(['half_day_morning', 'half_day_afternoon'] as const)('%s bernilai 0,5', (duration) => {
    expect(calculateWorkingDays('2027-01-22', '2027-01-22', duration)).toBe(0.5)
  })
  it('menolak lebih dari satu tanggal', () => {
    expect(() => calculateWorkingDays('2027-01-22', '2027-01-23', 'half_day_morning')).toThrow(/satu tanggal/)
  })
  it('menolak akhir pekan', () => {
    expect(() => calculateWorkingDays('2027-01-23', '2027-01-23', 'half_day_morning')).toThrow(/hari kerja/)
  })
  it('menolak hari libur', () => {
    expect(() => calculateWorkingDays('2027-01-22', '2027-01-22', 'half_day_afternoon', new Set(['2027-01-22']))).toThrow(/hari kerja/)
  })
})

describe('jalur penyetuju', () => {
  const cases: [string, EmployeeRole, boolean, Approver[], boolean][] = [
    ['Staf Non-Admin', 'staff', false, ['pm', 'hr', 'gm'], false],
    ['Staf Admin', 'staff', true, ['am', 'pm', 'hr', 'gm'], false],
    ['AM', 'am', true, ['pm', 'hr', 'gm'], false],
    ['PM', 'pm', false, ['hr', 'gm'], false],
    ['HR', 'hr', false, [], true],
    ['GM', 'gm', false, [], true],
  ]
  it.each(cases)('%s', (_label, role, requiresAmApproval, approvers, isFormality) => {
    expect(buildApprovalChain(role, requiresAmApproval)).toEqual({ approvers, isFormality })
  })
})
