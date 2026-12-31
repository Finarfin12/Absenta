import { describe, expect, it } from 'vitest'
import { matchesWorkerSearch } from './HrAdmin'
import type { Job, Unit, Worker } from './api'

const units: Unit[] = [
  { id: 'unit-fin', name: 'Finance', pm_employee_id: null, is_active: true },
  { id: 'unit-ops', name: 'Operasional', pm_employee_id: null, is_active: true },
]

const jobs: Job[] = [
  { id: 'job-mkt', name: 'Marketing Specialist', requires_am_approval: false, default_approver_id: null, is_active: true },
  { id: 'job-hr', name: 'HR Manager', requires_am_approval: false, default_approver_id: null, is_active: true },
]

const workerMarketing: Worker = {
  id: 'w-1',
  full_name: 'Rina Saputra',
  employee_code: 'ABS-101',
  email: 'rina@example.test',
  role: 'pm',
  business_unit_id: 'unit-fin',
  job_title_id: 'job-mkt',
  assigned_am_id: null,
  is_active: true,
}

const workerHr: Worker = {
  id: 'w-2',
  full_name: 'Budi Santoso',
  employee_code: 'ABS-202',
  email: 'budi@example.test',
  role: 'hr',
  business_unit_id: 'unit-ops',
  job_title_id: 'job-hr',
  assigned_am_id: null,
  is_active: true,
}

describe('matchesWorkerSearch (NUI-05)', () => {
  const data = { units, jobs }

  it('matches all workers when query is empty or whitespace', () => {
    expect(matchesWorkerSearch(workerMarketing, data, '')).toBe(true)
    expect(matchesWorkerSearch(workerMarketing, data, '   ')).toBe(true)
  })

  it('matches by full name and employee code (case-insensitive)', () => {
    expect(matchesWorkerSearch(workerMarketing, data, 'rina')).toBe(true)
    expect(matchesWorkerSearch(workerMarketing, data, 'abs-101')).toBe(true)
    expect(matchesWorkerSearch(workerMarketing, data, 'budi')).toBe(false)
  })

  it('matches by job title name', () => {
    expect(matchesWorkerSearch(workerMarketing, data, 'marketing')).toBe(true)
    expect(matchesWorkerSearch(workerHr, data, 'marketing')).toBe(false)
  })

  it('matches by business unit name', () => {
    expect(matchesWorkerSearch(workerMarketing, data, 'finance')).toBe(true)
    expect(matchesWorkerSearch(workerHr, data, 'finance')).toBe(false)
  })

  it('matches by role code and label (case-insensitive)', () => {
    expect(matchesWorkerSearch(workerMarketing, data, 'PM')).toBe(true)
    expect(matchesWorkerSearch(workerHr, data, 'hr')).toBe(true)
    expect(matchesWorkerSearch(workerMarketing, data, 'hr')).toBe(false)
  })
})
