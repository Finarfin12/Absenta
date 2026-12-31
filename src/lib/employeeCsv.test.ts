import { describe, expect, it } from 'vitest'
import { buildEmployeeCsvTemplate, buildEmployeesCsv, parseEmployeeCsv } from './employeeCsv'
import type { Job, Unit, Worker } from '../features/review/api'

describe('parseEmployeeCsv (V111-01)', () => {
  it('parses valid comma-separated CSV with EN headers and quoted values', () => {
    const csv = [
      'employee_code,full_name,email,role,job_title_name,business_unit_name,is_active',
      'OPS-001,"Santoso, Budi",budi@example.test,staff,"Senior ""Ops"" Lead",Operasional,true',
      'HR-002,Siti Aminah,SITI@EXAMPLE.TEST,hr,HR Manager,SDM,false',
    ].join('\n')

    const result = parseEmployeeCsv(csv)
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
    ])
  })

  it('parses valid semicolon-separated CSV with ID headers and BOM', () => {
    const csv = [
      '\uFEFFkode;nama lengkap;email kerja;peran;jabatan;bisnis unit;aktif',
      'AM-010;Rina Wijaya;rina@example.test;am;Account Manager;Komersial;ya',
      'PM-011;Doni Pratama;doni@example.test;pm;Unit Lead;Operasional;tidak',
    ].join('\r\n')

    const result = parseEmployeeCsv(csv)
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

describe('parseEmployeeCsv validation (V111-02)', () => {
  it('reports invalid rows with row numbers while keeping valid rows', () => {
    const csv = [
      'employee_code,full_name,email,role,job_title_name,business_unit_name',
      'OK-001,Andi,andi@example.test,staff,Operator,Operasional',
      'BAD-002,Beni,email-tanpa-at,staff,Operator,Operasional',
      'BAD-003,Cici,cici@example.test,direktur,Manager,Keuangan',
      ',Dedi,,staff,Operator,',
    ].join('\n')

    const result = parseEmployeeCsv(csv)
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

  it('reports missing required headers', () => {
    const result = parseEmployeeCsv('kode,nama\nA-1,Budi')
    expect(result.rows).toEqual([])
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0].row).toBe(1)
    expect(result.errors[0].message).toContain('Header wajib tidak lengkap')
  })
})

describe('buildEmployeesCsv & buildEmployeeCsvTemplate (V111-03)', () => {
  it('builds export CSV with UTF-8 BOM and proper quote escaping', () => {
    const units: Unit[] = [{ id: 'u1', name: 'Operasional, Timur', pm_employee_id: null, is_active: true }]
    const jobs: Job[] = [{ id: 'j1', name: 'Senior "Ops"', requires_am_approval: false, default_approver_id: null, is_active: true }]
    const workers: Worker[] = [{
      id: 'w1',
      employee_code: 'OPS-001',
      full_name: 'Budi, S.T.',
      email: 'budi@example.test',
      role: 'staff',
      business_unit_id: 'u1',
      job_title_id: 'j1',
      assigned_am_id: null,
      is_active: true,
    }]

    const csv = buildEmployeesCsv(workers, units, jobs)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const lines = csv.slice(1).split('\r\n')
    expect(lines[0]).toBe('employee_code,full_name,email,role,job_title_name,business_unit_name,is_active')
    expect(lines[1]).toBe('OPS-001,"Budi, S.T.",budi@example.test,staff,"Senior ""Ops""","Operasional, Timur",true')
  })

  it('builds template CSV with UTF-8 BOM, headers, and one example row', () => {
    const template = buildEmployeeCsvTemplate()
    expect(template.startsWith('\uFEFF')).toBe(true)
    const lines = template.slice(1).split('\r\n')
    expect(lines).toHaveLength(2)
    const parsed = parseEmployeeCsv(template)
    expect(parsed.errors).toEqual([])
    expect(parsed.rows).toHaveLength(1)
  })
})
