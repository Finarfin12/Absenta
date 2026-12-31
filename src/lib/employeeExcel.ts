import type { EmployeeRole } from './leave'
import type { Job, Unit, Worker } from '../features/review/api'

export type EmployeeExcelRow = {
  employee_code: string
  full_name: string
  email: string
  role: EmployeeRole
  job_title_name: string
  business_unit_name: string
  is_active: boolean
}

export type EmployeeExcelError = {
  row: number
  message: string
}

export type EmployeeExcelParseResult = {
  rows: EmployeeExcelRow[]
  errors: EmployeeExcelError[]
}

const VALID_ROLES = new Set<string>(['staff', 'am', 'pm', 'hr', 'gm'])

const HEADER_ALIASES: Record<string, keyof EmployeeExcelRow> = {
  employee_code: 'employee_code',
  kode: 'employee_code',
  kode_karyawan: 'employee_code',
  id_karyawan: 'employee_code',
  full_name: 'full_name',
  nama: 'full_name',
  nama_lengkap: 'full_name',
  email: 'email',
  email_kerja: 'email',
  role: 'role',
  peran: 'role',
  job_title_name: 'job_title_name',
  job_title: 'job_title_name',
  jabatan: 'job_title_name',
  business_unit_name: 'business_unit_name',
  business_unit: 'business_unit_name',
  bisnis_unit: 'business_unit_name',
  unit: 'business_unit_name',
  is_active: 'is_active',
  aktif: 'is_active',
  status: 'is_active',
}

const EXCEL_HEADERS: (keyof EmployeeExcelRow)[] = [
  'employee_code',
  'full_name',
  'email',
  'role',
  'job_title_name',
  'business_unit_name',
  'is_active',
]

const EXCEL_COLUMN_WIDTHS = [16, 26, 28, 10, 22, 22, 12]

function normalizeHeader(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return String(value).trim()
}

function parseActiveFlag(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'number') return raw !== 0
  const normalized = String(raw).trim().toLowerCase()
  if (!normalized) return true
  if (['false', '0', 'tidak', 'no', 'nonaktif', 'inactive'].includes(normalized)) return false
  return true
}

function isRowEmpty(cells: readonly unknown[]): boolean {
  return cells.every(cell => cellToString(cell) === '')
}

export function parseEmployeeSheetRows(
  sheetRows: readonly (readonly unknown[])[],
): EmployeeExcelParseResult {
  let headerIndex = -1
  for (let i = 0; i < sheetRows.length; i += 1) {
    if (!isRowEmpty(sheetRows[i])) {
      headerIndex = i
      break
    }
  }

  if (headerIndex === -1) {
    return { rows: [], errors: [{ row: 1, message: 'File Excel kosong.' }] }
  }

  const headerCells = sheetRows[headerIndex]
  const columnMap = new Map<number, keyof EmployeeExcelRow>()

  headerCells.forEach((cell, idx) => {
    const canonical = HEADER_ALIASES[normalizeHeader(cellToString(cell))]
    if (canonical && ![...columnMap.values()].includes(canonical)) {
      columnMap.set(idx, canonical)
    }
  })

  const requiredColumns: (keyof EmployeeExcelRow)[] = [
    'employee_code',
    'full_name',
    'email',
    'role',
    'job_title_name',
    'business_unit_name',
  ]
  const mappedFields = new Set(columnMap.values())
  const missingHeaders = requiredColumns.filter(col => !mappedFields.has(col))
  if (missingHeaders.length > 0) {
    return {
      rows: [],
      errors: [{ row: headerIndex + 1, message: `Header wajib tidak lengkap: ${missingHeaders.join(', ')}` }],
    }
  }

  const rows: EmployeeExcelRow[] = []
  const errors: EmployeeExcelError[] = []

  for (let i = headerIndex + 1; i < sheetRows.length; i += 1) {
    const cells = sheetRows[i]
    if (isRowEmpty(cells)) continue

    const rowNumber = i + 1
    const record: Partial<Record<keyof EmployeeExcelRow, unknown>> = {}

    columnMap.forEach((field, idx) => {
      record[field] = cells[idx]
    })

    const employee_code = cellToString(record.employee_code)
    const full_name = cellToString(record.full_name)
    const email = cellToString(record.email).toLowerCase()
    const rawRole = cellToString(record.role)
    const role = rawRole.toLowerCase()
    const job_title_name = cellToString(record.job_title_name)
    const business_unit_name = cellToString(record.business_unit_name)
    const is_active = parseActiveFlag(record.is_active)

    const issues: string[] = []
    if (!employee_code) issues.push('Kode karyawan kosong')
    if (!full_name) issues.push('Nama lengkap kosong')
    if (!email) issues.push('Email kosong')
    else if (!/^[^\s@]+@[^\s@]+$/.test(email)) issues.push('Format email tidak valid')
    if (!role) issues.push('Peran kosong')
    else if (!VALID_ROLES.has(role)) issues.push(`Peran tidak valid: ${rawRole}`)
    if (!job_title_name) issues.push('Jabatan kosong')
    if (!business_unit_name) issues.push('Bisnis unit kosong')

    if (issues.length > 0) {
      errors.push({ row: rowNumber, message: issues.join('; ') })
      continue
    }

    rows.push({
      employee_code,
      full_name,
      email,
      role: role as EmployeeRole,
      job_title_name,
      business_unit_name,
      is_active,
    })
  }

  return { rows, errors }
}

export async function parseEmployeeExcelFile(file: File | Blob): Promise<EmployeeExcelParseResult> {
  const { readSheet } = await import('read-excel-file/universal-single-thread')
  const sheetRows = await readSheet(file)
  return parseEmployeeSheetRows(sheetRows)
}

export async function buildEmployeesExcelBlob(
  workers: readonly Worker[],
  units: readonly Unit[],
  jobs: readonly Job[],
): Promise<Blob> {
  const unitNames = new Map(units.map(unit => [unit.id, unit.name]))
  const jobNames = new Map(jobs.map(job => [job.id, job.name]))

  const dataRows = workers.map(worker => [
    worker.employee_code,
    worker.full_name,
    worker.email,
    worker.role,
    jobNames.get(worker.job_title_id) ?? '',
    unitNames.get(worker.business_unit_id) ?? '',
    worker.is_active,
  ])

  const { default: writeXlsx } = await import('write-excel-file/universal-single-thread')
  return writeXlsx(
    [
      EXCEL_HEADERS.map(value => ({ value, fontWeight: 'bold' as const })),
      ...dataRows,
    ],
    {
      sheet: 'Karyawan',
      columns: EXCEL_COLUMN_WIDTHS.map(width => ({ width })),
    },
  ).toBlob()
}

export async function buildEmployeeExcelTemplateBlob(): Promise<Blob> {
  const { default: writeXlsx } = await import('write-excel-file/universal-single-thread')
  return writeXlsx(
    [
      EXCEL_HEADERS.map(value => ({ value, fontWeight: 'bold' as const })),
      ['OPS-012', 'Budi Santoso', 'budi@perusahaan.id', 'staff', 'Operator', 'Operasional', true],
    ],
    {
      sheet: 'Karyawan',
      columns: EXCEL_COLUMN_WIDTHS.map(width => ({ width })),
    },
  ).toBlob()
}
