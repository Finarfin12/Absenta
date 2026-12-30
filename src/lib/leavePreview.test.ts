import { describe, expect, it } from 'vitest'
import { findUnitConflicts, summarizeLeavePreview } from './leavePreview'

describe('leavePreview', () => {
  it('merangkum hari kerja, proyeksi sisa saldo, dan daftar bentrok tanpa duplikat', () => {
    const summary = summarizeLeavePreview({
      years: [
        { year: 2026, days: 2.5, available: 8 },
        { year: 2027, days: 1, available: 12 },
      ],
      conflicts: ['Siti Aminah', 'Budi Santoso', 'Siti Aminah', ' '],
    })

    expect(summary.totalDays).toBe(3.5)
    expect(summary.insufficient).toBe(false)
    expect(summary.projections).toEqual([
      { year: 2026, days: 2.5, availableBefore: 8, projectedRemaining: 5.5, insufficient: false },
      { year: 2027, days: 1, availableBefore: 12, projectedRemaining: 11, insufficient: false },
    ])
    expect(summary.conflictNames).toEqual(['Budi Santoso', 'Siti Aminah'])
  })

  it('menandai saldo tidak mencukupi bila proyeksi negatif', () => {
    const summary = summarizeLeavePreview({
      years: [{ year: 2027, days: 5, available: 3 }],
      conflicts: [],
    })

    expect(summary.insufficient).toBe(true)
    expect(summary.projections[0].projectedRemaining).toBe(-2)
    expect(summary.projections[0].insufficient).toBe(true)
  })

  it('mendeteksi bentrok rekan di bisnis unit yang sama saja', () => {
    const conflicts = findUnitConflicts(
      [
        { name: 'Rina', unit: 'Operasional', start: '2027-01-10', end: '2027-01-12', status: 'approved' },
        { name: 'Dedi', unit: 'Operasional', start: '2027-01-12', end: '2027-01-13', status: 'pending' },
        { name: 'Saya Sendiri', unit: 'Operasional', start: '2027-01-10', end: '2027-01-12', status: 'approved', mine: true },
        { name: 'Unit Lain', unit: 'Keuangan', start: '2027-01-10', end: '2027-01-12', status: 'approved' },
        { name: 'Tidak Irisan', unit: 'Operasional', start: '2027-01-15', end: '2027-01-16', status: 'approved' },
      ],
      'Operasional',
      '2027-01-11',
      '2027-01-12',
    )

    expect(conflicts).toEqual(['Dedi', 'Rina'])
  })
})
