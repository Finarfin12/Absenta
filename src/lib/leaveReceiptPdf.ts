import type { Approver, Duration } from './leave'
import { dateRange, durationLabels, formatDays, formatTime } from '../features/leave/shared'

export type LeaveReceiptApprover = {
  role: Approver
  role_label?: string
  name?: string | null
  status: 'pending' | 'approved' | 'rejected'
  acted_at: string | null
}

export type LeaveReceiptData = {
  request_code: string
  employee_name: string
  employee_code?: string | null
  business_unit_name?: string | null
  start_date: string
  end_date: string
  duration_type: Duration
  working_days: number
  approvals: LeaveReceiptApprover[]
}

const roleLabels: Record<Approver, string> = {
  am: 'AM',
  pm: 'PM Unit',
  hr: 'HR',
  gm: 'GM',
}

const decisionLabels: Record<LeaveReceiptApprover['status'], string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
}

export async function generateLeaveReceiptPdf(data: LeaveReceiptData): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', putOnlyUsedFonts: true })

  // Header band
  doc.setFillColor(67, 56, 202)
  doc.rect(0, 0, 210, 32, 'F')
  doc.setTextColor(255, 255, 255)
  doc.setFontSize(20)
  doc.setFont('helvetica', 'bold')
  doc.text('Absenta', 18, 15)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'normal')
  doc.text('Bukti Persetujuan Cuti Tahunan', 18, 24)
  doc.setFontSize(10)
  doc.text(data.request_code, 192, 24, { align: 'right' })

  // Reset body text color
  doc.setTextColor(23, 32, 51)
  let y = 46

  // Status badge pill
  doc.setFillColor(220, 252, 231)
  doc.roundedRect(18, y - 6, 42, 9, 2, 2, 'F')
  doc.setTextColor(22, 101, 52)
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  doc.text('Status: Disetujui', 22, y)
  doc.setTextColor(23, 32, 51)
  y += 14

  // Employee & leave details
  const rows: [string, string][] = [
    ['Kode Pengajuan', data.request_code],
    ['Nama Karyawan', data.employee_name],
    ['ID Karyawan', data.employee_code || '-'],
    ['Bisnis Unit', data.business_unit_name || '-'],
    ['Periode Cuti', dateRange(data.start_date, data.end_date)],
    ['Durasi', `${durationLabels[data.duration_type]} · ${formatDays(data.working_days)}`],
    ['Status', 'Disetujui'],
  ]

  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('Ringkasan Pengajuan', 18, y)
  y += 4
  doc.setDrawColor(226, 232, 240)
  doc.line(18, y, 192, y)
  y += 8

  doc.setFontSize(10.5)
  for (const [label, value] of rows) {
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(71, 85, 105)
    doc.text(label, 18, y)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(23, 32, 51)
    const wrapped = doc.splitTextToSize(value, 118)
    doc.text(wrapped, 74, y)
    y += Math.max(8, wrapped.length * 5.5 + 2.5)
  }

  y += 8
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(23, 32, 51)
  doc.text('Riwayat Persetujuan', 18, y)
  y += 4
  doc.setDrawColor(226, 232, 240)
  doc.line(18, y, 192, y)
  y += 8

  if (data.approvals.length === 0) {
    doc.setFontSize(10.5)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(71, 85, 105)
    doc.text('Persetujuan eksekutif tercatat otomatis saat pengajuan dikirim.', 18, y)
    y += 10
  } else {
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(71, 85, 105)
    doc.text('Peran', 18, y)
    doc.text('Penyetuju', 48, y)
    doc.text('Keputusan', 108, y)
    doc.text('Waktu', 142, y)
    y += 3
    doc.line(18, y, 192, y)
    y += 7

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(23, 32, 51)
    for (const item of data.approvals) {
      doc.setFont('helvetica', 'bold')
      const roleLines = doc.splitTextToSize(item.role_label || roleLabels[item.role], 28)
      doc.text(roleLines, 18, y)
      doc.setFont('helvetica', 'normal')
      const approverName = doc.splitTextToSize(item.name || '-', 56)
      doc.text(approverName, 48, y)
      doc.text(decisionLabels[item.status], 108, y)
      doc.text(item.acted_at ? formatTime(item.acted_at) : '-', 142, y)
      y += Math.max(8, roleLines.length * 5 + 3, approverName.length * 5 + 3)
    }
  }

  // Footer
  doc.setDrawColor(226, 232, 240)
  doc.line(18, 274, 192, 274)
  doc.setFontSize(9)
  doc.setTextColor(100, 116, 139)
  doc.text('Dokumen diterbitkan secara elektronik oleh Absenta pada ' + formatTime(new Date().toISOString()), 18, 281)

  return doc.output('blob')
}

export async function downloadLeaveReceiptPdf(data: LeaveReceiptData) {
  const [{ downloadBlob }, blob] = await Promise.all([
    import('../features/review/download'),
    generateLeaveReceiptPdf(data),
  ])
  const safeCode = data.request_code.replace(/[^a-zA-Z0-9_-]/g, '_')
  await downloadBlob(blob, `bukti-cuti-${safeCode}.pdf`)
}
