import type { EmployeeRole } from './leave'
import type { Job, Unit, Worker } from '../features/review/api'

export type EmployeeCsvRow = {
  employee_code: string
  full_name: string
  email: string
  role: EmployeeRole
  job_title_name: string
  business_unit_name: string
  is_active: boolean
}

export type EmployeeCsvError = {
  row: number
  message: string
}

export type EmployeeCsvParseResult = {
  rows: EmployeeCsvRow[]
  errors: EmployeeCsvError[]
}

const VALID_ROLES = new Set<string>(['staff', 'am', 'pm', 'hr', 'gm'])

const HEADER_ALIASES: Record<string, keyof EmployeeCsvRow> = {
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

const CSV_HEADERS: (keyof EmployeeCsvRow)[] = [
  'employee_code',
  'full_name',
  'email',
  'role',
  'job_title_name',
  'business_unit_name',
  'is_active',
]

function normalizeHeader(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

function detectDelimiter(headerLine: string): ',' | ';' {
  let commas = 0
  let semis = 0
  let quoted = false
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i]
    if (ch === '"') {
      if (quoted && headerLine[i + 1] === '"') {
        i += 1
      } else {
        quoted = !quoted
      }
    } else if (!quoted) {
      if (ch === ',') commas += 1
      else if (ch === ';') semis += 1
    }
  }
  return semis > commas ? ';' : ','
}

export function parseCsvLine(line: string, delimiter: ',' | ';' = ','): string[] {
  const fields: string[] = []
  let current = ''
  let quoted = false

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i += 1
        } else {
          quoted = false
        }
      } else {
        current += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === delimiter) {
      fields.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  fields.push(current)
  return fields
}

function parseActiveFlag(raw: string | undefined): boolean {
  const normalized = (raw ?? '').trim().toLowerCase()
  if (!normalized) return true
  if (['false', '0', 'tidak', 'no', 'nonaktif', 'inactive'].includes(normalized)) return false
  return true
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n;]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export function parseEmployeeCsv(text: string): EmployeeCsvParseResult {
  const cleaned = text.replace(/^\uFEFF/, '')
  const rawLines = cleaned.split(/\r\n|\n|\r/)

  let headerIndex = -1
  for (let i = 0; i < rawLines.length; i += 1) {
    if (rawLines[i].trim() !== '') {
      headerIndex = i
      break
    }
  }

  if (headerIndex === -1) {
    return { rows: [], errors: [{ row: 1, message: 'File CSV kosong.' }] }
  }

  const headerLine = rawLines[headerIndex]
  const delimiter = detectDelimiter(headerLine)
  const headerCells = parseCsvLine(headerLine, delimiter)
  const columnMap = new Map<number, keyof EmployeeCsvRow>()

  headerCells.forEach((cell, idx) => {
    const canonical = HEADER_ALIASES[normalizeHeader(cell)]
    if (canonical && ![...columnMap.values()].includes(canonical)) {
      columnMap.set(idx, canonical)
    }
  })

  const requiredColumns: (keyof EmployeeCsvRow)[] = [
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

  const rows: EmployeeCsvRow[] = []
  const errors: EmployeeCsvError[] = []

  for (let i = headerIndex + 1; i < rawLines.length; i += 1) {
    const line = rawLines[i]
    if (line.trim() === '') continue

    const rowNumber = i + 1
    const cells = parseCsvLine(line, delimiter)
    const record: Partial<Record<keyof EmployeeCsvRow, string>> = {}

    columnMap.forEach((field, idx) => {
      record[field] = (cells[idx] ?? '').trim()
    })

    const employee_code = record.employee_code ?? ''
    const full_name = record.full_name ?? ''
    const email = (record.email ?? '').toLowerCase()
    const role = (record.role ?? '').toLowerCase()
    const job_title_name = record.job_title_name ?? ''
    const business_unit_name = record.business_unit_name ?? ''
    const is_active = parseActiveFlag(record.is_active)

    const issues: string[] = []
    if (!employee_code) issues.push('Kode karyawan kosong')
    if (!full_name) issues.push('Nama lengkap kosong')
    if (!email) issues.push('Email kosong')
    else if (!/^[^\s@]+@[^\s@]+$/.test(email)) issues.push('Format email tidak valid')
    if (!role) issues.push('Peran kosong')
    else if (!VALID_ROLES.has(role)) issues.push(`Peran tidak valid: ${record.role}`)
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

export function buildEmployeesCsv(
  workers: readonly Worker[],
  units: readonly Unit[],
  jobs: readonly Job[],
): string {
  const unitNames = new Map(units.map(unit => [unit.id, unit.name]))
  const jobNames = new Map(jobs.map(job => [job.id, job.name]))

  const lines: string[] = [CSV_HEADERS.join(',')]
  for (const worker of workers) {
    const cells = [
      worker.employee_code,
      worker.full_name,
      worker.email,
      worker.role,
      jobNames.get(worker.job_title_id) ?? '',
      unitNames.get(worker.business_unit_id) ?? '',
      worker.is_active ? 'true' : 'false',
    ]
    lines.push(cells.map(escapeCsvCell).join(','))
  }

  return '\uFEFF' + lines.join('\r\n')
}

export function buildEmployeeCsvTemplate(): string {
  const lines = [
    CSV_HEADERS.join(','),
    'OPS-012,Budi Santoso,budi@perusahaan.id,staff,Operator,Operasional,true',
  ]
  return '\uFEFF' + lines.join('\r\n')
}
