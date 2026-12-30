import type { Report, ReportRow } from './api'
import { statusLabels } from '../leave/shared'

export const reportHeaders = ['Kode pengajuan', 'Karyawan', 'Bisnis Unit', 'Mulai', 'Selesai', 'Hari kerja', 'Status']

export function reportCells(row: ReportRow) {
  return [row.request_code, row.employee_name, row.unit_name, row.start_date, row.end_date,
    row.working_days, statusLabels[row.status]]
}

const summary = (report: Report) => ['Total', report.count + ' pengajuan', '', '', '', report.days, '']

function csvCell(cell: string | number) {
  if (typeof cell === 'number') return String(cell)
  const text = /^[\s\uFEFF]*(?:[=+@-]|\t|\r|\n)/.test(cell) ? "'" + cell : cell
  return '"' + text.replaceAll('"', '""') + '"'
}

export async function exportReport(report: Report, format: 'xlsx' | 'csv' | 'pdf'): Promise<Blob> {
  const rows = report.rows.map(reportCells)
  if (format === 'csv') {
    const lines = [reportHeaders, ...rows, summary(report)].map(row => row.map(csvCell).join(','))
    return new Blob(['\uFEFF', lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  }
  if (format === 'xlsx') {
    const { default: writeXlsx } = await import('write-excel-file/universal-single-thread')
    return writeXlsx([
      reportHeaders.map(value => ({ value, fontWeight: 'bold' })),
      ...rows, summary(report),
    ], { sheet: 'Laporan cuti', columns: [19, 27, 25, 13, 13, 11, 24].map(width => ({ width })) }).toBlob()
  }
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const document = new jsPDF({ orientation: 'landscape', putOnlyUsedFonts: true })
  document.setFontSize(17)
  document.text('Laporan cuti tahunan', 14, 15)
  document.setFontSize(11)
  document.text('Total pengajuan: ' + report.count + '   Total hari kerja: ' + report.days, 14, 23)
  autoTable(document, {
    startY: 28, head: [reportHeaders], body: rows, theme: 'striped',
    styles: { fontSize: 9, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 38 }, 1: { cellWidth: 54 }, 2: { cellWidth: 51 }, 5: { halign: 'right' } },
    rowPageBreak: 'avoid',
  })
  return document.output('blob')
}
