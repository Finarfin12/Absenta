import { describe, expect, it } from 'vitest'
import { findUnitConflicts, formatInsufficientBalanceMessage, summarizeLeavePreview } from './leavePreview'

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

  it('V110-01: memformat pesan saldo tidak mencukupi untuk 1 tahun', () => {
    expect(
      formatInsufficientBalanceMessage([
        { year: 2027, days: 19, availableBefore: 0, projectedRemaining: -19, insufficient: true },
      ]),
    ).toBe('Saldo cuti tahun 2027 tidak mencukupi (tersedia 0 hari, butuh 19 hari).')
  })

  it('V110-02: memformat pesan saldo tidak mencukupi untuk setengah hari dan lintas tahun', () => {
    expect(
      formatInsufficientBalanceMessage([
        { year: 2026, days: 2.5, availableBefore: 1, projectedRemaining: -1.5, insufficient: true },
        { year: 2027, days: 1, availableBefore: 0, projectedRemaining: -1, insufficient: true },
      ]),
    ).toBe(
      'Saldo cuti tahun 2026 tidak mencukupi (tersedia 1 hari, butuh 2,5 hari). Saldo cuti tahun 2027 tidak mencukupi (tersedia 0 hari, butuh 1 hari).',
    )
  })

  it('V110-03: mengembalikan null bila semua proyeksi saldo mencukupi', () => {
    expect(
      formatInsufficientBalanceMessage([
        { year: 2026, days: 2, availableBefore: 5, projectedRemaining: 3, insufficient: false },
        { year: 2027, days: 1, availableBefore: 1, projectedRemaining: 0, insufficient: false },
      ]),
    ).toBeNull()
  })
})
