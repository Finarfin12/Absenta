import { describe, expect, it } from 'vitest'
import { matchesReviewSearch } from './ReviewQueue'

const sampleRow = {
  employee_name: 'Siti Aminah',
  unit_name: 'Operasional Timur',
  request_code: 'CT-2026-0042',
}

describe('V19-04 matchesReviewSearch', () => {
  it('returns true for empty or whitespace query', () => {
    expect(matchesReviewSearch(sampleRow, '')).toBe(true)
    expect(matchesReviewSearch(sampleRow, '   ')).toBe(true)
  })

  it('matches employee_name, unit_name, and request_code case-insensitively', () => {
    expect(matchesReviewSearch(sampleRow, 'siti')).toBe(true)
    expect(matchesReviewSearch(sampleRow, 'AMINAH')).toBe(true)
    expect(matchesReviewSearch(sampleRow, 'timur')).toBe(true)
    expect(matchesReviewSearch(sampleRow, 'ct-2026-0042')).toBe(true)
    expect(matchesReviewSearch(sampleRow, '  0042  ')).toBe(true)
  })

  it('returns false when query does not match any searchable field', () => {
    expect(matchesReviewSearch(sampleRow, 'Budi')).toBe(false)
    expect(matchesReviewSearch(sampleRow, 'Keuangan')).toBe(false)
    expect(matchesReviewSearch(sampleRow, 'CT-2025-9999')).toBe(false)
  })
})
