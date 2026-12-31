import { describe, expect, it } from 'vitest'
import {
  buildEmployeeExcelTemplateBlob,
  buildEmployeesExcelBlob,
  parseEmployeeExcelFile,
  parseEmployeeSheetRows,
} from './employeeExcel'
import type { Job, Unit, Worker } from '../features/review/api'

describe('parseEmployeeSheetRows (V112-01)', () => {
  it('parses valid EN headers with boolean, number, and string values', () => {
    const result = parseEmployeeSheetRows([
      ['employee_code', 'full_name', 'email', 'role', 'job_title_name', 'business_unit_name', 'is_active'],
      ['OPS-001', 'Santoso, Budi', 'budi@example.test', 'staff', 'Senior "Ops" Lead', 'Operasional', true],
      ['HR-002', 'Siti Aminah', 'SITI@EXAMPLE.TEST', 'hr', 'HR Manager', 'SDM', false],
      [1003, 'Agus Salim', 'agus@example.test', 'gm', 'General Manager', 'Manajemen', 0],
    ])

    expect(result.errors).toEqual([])
    expect(result.rows).toEqual([
      {
        employee_code: 'OPS-001',
        full_name: 'Santoso, Budi',
        email: 'budi@example.test',
        role: 'staff',
        job_title_name: 'Senior "Ops" Lead',
        business_unit_name: 'Operasional',
        is_active: true,
      },
      {
        employee_code: 'HR-002',
        full_name: 'Siti Aminah',
        email: 'siti@example.test',
        role: 'hr',
        job_title_name: 'HR Manager',
        business_unit_name: 'SDM',
        is_active: false,
      },
      {
        employee_code: '1003',
        full_name: 'Agus Salim',
        email: 'agus@example.test',
        role: 'gm',
        job_title_name: 'General Manager',
        business_unit_name: 'Manajemen',
        is_active: false,
      },
    ])
  })

  it('parses valid ID headers and skips blank rows', () => {
    const result = parseEmployeeSheetRows([
      ['kode', 'nama lengkap', 'email kerja', 'peran', 'jabatan', 'bisnis unit', 'aktif'],
      ['AM-010', 'Rina Wijaya', 'rina@example.test', 'am', 'Account Manager', 'Komersial', 'ya'],
      [null, '', null, null, null, null, null],
      ['PM-011', 'Doni Pratama', 'doni@example.test', 'pm', 'Unit Lead', 'Operasional', 'tidak'],
    ])

    expect(result.errors).toEqual([])
    expect(result.rows).toEqual([
      {
        employee_code: 'AM-010',
        full_name: 'Rina Wijaya',
        email: 'rina@example.test',
        role: 'am',
        job_title_name: 'Account Manager',
        business_unit_name: 'Komersial',
        is_active: true,
      },
      {
        employee_code: 'PM-011',
        full_name: 'Doni Pratama',
        email: 'doni@example.test',
        role: 'pm',
        job_title_name: 'Unit Lead',
        business_unit_name: 'Operasional',
        is_active: false,
      },
    ])
  })
})

describe('parseEmployeeSheetRows validation (V112-02)', () => {
  it('reports invalid rows with 1-based Excel row numbers while keeping valid rows', () => {
    const result = parseEmployeeSheetRows([
      ['employee_code', 'full_name', 'email', 'role', 'job_title_name', 'business_unit_name'],
      ['OK-001', 'Andi', 'andi@example.test', 'staff', 'Operator', 'Operasional'],
      ['BAD-002', 'Beni', 'email-tanpa-at', 'staff', 'Operator', 'Operasional'],
      ['BAD-003', 'Cici', 'cici@example.test', 'direktur', 'Manager', 'Keuangan'],
      [null, 'Dedi', '', 'staff', 'Operator', ''],
    ])

    expect(result.rows).toEqual([
      {
        employee_code: 'OK-001',
        full_name: 'Andi',
        email: 'andi@example.test',
        role: 'staff',
        job_title_name: 'Operator',
        business_unit_name: 'Operasional',
        is_active: true,
      },
    ])
    expect(result.errors).toHaveLength(3)
    expect(result.errors[0].row).toBe(3)
    expect(result.errors[0].message).toContain('email')
    expect(result.errors[1].row).toBe(4)
    expect(result.errors[1].message).toContain('Peran tidak valid')
    expect(result.errors[2].row).toBe(5)
    expect(result.errors[2].message).toContain('Kode karyawan kosong')
    expect(result.errors[2].message).toContain('Bisnis unit kosong')
  })

  it('reports missing required headers and empty sheets', () => {
    const missing = parseEmployeeSheetRows([
      ['kode', 'nama'],
      ['A-1', 'Budi'],
    ])
    expect(missing.rows).toEqual([])
    expect(missing.errors).toHaveLength(1)
    expect(missing.errors[0].row).toBe(1)
    expect(missing.errors[0].message).toContain('Header wajib tidak lengkap')

    const empty = parseEmployeeSheetRows([])
    expect(empty.rows).toEqual([])
    expect(empty.errors).toEqual([{ row: 1, message: 'File Excel kosong.' }])
  })
})

describe('buildEmployeesExcelBlob & buildEmployeeExcelTemplateBlob round-trip (V112-03)', () => {
  it('exports employees to .xlsx and parses back identically', async () => {
    const units: Unit[] = [{ id: 'u1', name: 'Operasional, Timur', pm_employee_id: null, is_active: true }]
    const jobs: Job[] = [{ id: 'j1', name: 'Senior "Ops"', requires_am_approval: false, default_approver_id: null, is_active: true }]
    const workers: Worker[] = [
      {
        id: 'w1',
        employee_code: 'OPS-001',
        full_name: 'Budi, S.T.',
        email: 'budi@example.test',
        role: 'staff',
        business_unit_id: 'u1',
        job_title_id: 'j1',
        assigned_am_id: null,
        is_active: true,
      },
      {
        id: 'w2',
        employee_code: 'OPS-002',
        full_name: 'Sari Dewi',
        email: 'sari@example.test',
        role: 'hr',
        business_unit_id: 'u1',
        job_title_id: 'j1',
        assigned_am_id: null,
        is_active: false,
      },
    ]

    const blob = await buildEmployeesExcelBlob(workers, units, jobs)
    expect(blob.size).toBeGreaterThan(0)

    const parsed = await parseEmployeeExcelFile(blob)
    expect(parsed.errors).toEqual([])
    expect(parsed.rows).toEqual([
      {
        employee_code: 'OPS-001',
        full_name: 'Budi, S.T.',
        email: 'budi@example.test',
        role: 'staff',
        job_title_name: 'Senior "Ops"',
        business_unit_name: 'Operasional, Timur',
        is_active: true,
      },
      {
        employee_code: 'OPS-002',
        full_name: 'Sari Dewi',
        email: 'sari@example.test',
        role: 'hr',
        job_title_name: 'Senior "Ops"',
        business_unit_name: 'Operasional, Timur',
        is_active: false,
      },
    ])
  })

  it('builds template .xlsx with one valid example row that parses cleanly', async () => {
    const blob = await buildEmployeeExcelTemplateBlob()
    expect(blob.size).toBeGreaterThan(0)

    const parsed = await parseEmployeeExcelFile(blob)
    expect(parsed.errors).toEqual([])
    expect(parsed.rows).toEqual([
      {
        employee_code: 'OPS-012',
        full_name: 'Budi Santoso',
        email: 'budi@perusahaan.id',
        role: 'staff',
        job_title_name: 'Operator',
        business_unit_name: 'Operasional',
        is_active: true,
      },
    ])
  })
})
