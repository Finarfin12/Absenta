import { Buffer } from 'node:buffer'
import { parse } from 'csv-parse/sync'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readSheet } from 'read-excel-file/node'
import { describe, expect, it } from 'vitest'
import type { Report } from './api'
import { exportReport, reportHeaders } from './report-export'

const report: Report = {
  count: 2, days: 3.5,
  rows: [
    { request_code: 'CT-2027-001', employee_name: 'Dewi, "Putri"', unit_name: 'Operasional',
      start_date: '2027-01-04', end_date: '2027-01-06', working_days: 3, status: 'approved' },
    { request_code: 'CT-2027-002', employee_name: 'André Saputra', unit_name: 'Operasional',
      start_date: '2027-01-07', end_date: '2027-01-07', working_days: 0.5, status: 'pending' },
  ],
}
const expected = [
  ['CT-2027-001', 'Dewi, "Putri"', 'Operasional', '2027-01-04', '2027-01-06', 3, 'Disetujui'],
  ['CT-2027-002', 'André Saputra', 'Operasional', '2027-01-07', '2027-01-07', 0.5, 'Menunggu'],
]

describe('Ekspor laporan HR', () => {
  it('menghasilkan Excel dengan seluruh kolom, angka numerik, dan baris total', async () => {
    const file = await exportReport(report, 'xlsx')
    const bytes = Buffer.from(await file.arrayBuffer())
    expect(bytes.subarray(0, 2).toString()).toBe('PK')
    const rows = await readSheet(bytes, 'Laporan cuti')
    expect(rows.slice(0, 3)).toEqual([reportHeaders, ...expected])
    expect(rows).toHaveLength(4)
    expect(rows[3]).toEqual(['Total', '2 pengajuan', null, null, null, 3.5, null])
  })

  it('menghasilkan CSV dengan Unicode, kutip, angka, dan pengaman formula spreadsheet', async () => {
    const file = await exportReport(report, 'csv')
    const rows = parse(Buffer.from(await file.arrayBuffer()), { bom: true })
    expect(rows).toEqual([reportHeaders, ...expected.map(row => row.map(String)), ['Total', '2 pengajuan', '', '', '', '3.5', '']])
    const unsafe = await exportReport({ count: 1, days: 3, rows: [{ ...report.rows[0], employee_name: ' +1+1' }] }, 'csv')
    expect(parse(await unsafe.text(), { bom: true })[1][1]).toBe("' +1+1")
  })

  it('menghasilkan PDF multipage yang bisa diparsing dengan semua baris dan total yang sesuai', async () => {
    const rows = Array.from({ length: 52 }, (_, i) => ({
      ...report.rows[i % 2], request_code: 'CT-2027-' + String(i + 101),
    }))
    const total = rows.reduce((days, row) => days + row.working_days, 0)
    const file = await exportReport({ rows, count: rows.length, days: total }, 'pdf')
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    const task = getDocument({ data: bytes, useSystemFonts: true })
    try {
      const pdf = await task.promise
      expect(pdf.numPages).toBeGreaterThan(1)
      const pages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)))
      const contents = await Promise.all(pages.map(page => page.getTextContent()))
      const cells = contents.flatMap(content => content.items.flatMap(item => 'str' in item ? [item.str] : []))
      expect(cells.filter(cell => /^CT-2027-\d+$/.test(cell))).toEqual(rows.map(row => row.request_code))
      expect(cells.filter(cell => cell === '3' || cell === '0.5').reduce((sum, day) => sum + Number(day), 0)).toBe(total)
      expect(cells.join(' ')).toMatch(/Total pengajuan: 52\s+Total hari kerja: 91/)
      expect(cells).toContain('Dewi, "Putri"')
      expect(cells).toContain('André Saputra')
    } finally { await task.destroy() }
  })
})
