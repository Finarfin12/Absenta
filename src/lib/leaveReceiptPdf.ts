import type { Approver, Duration } from './leave'
import { dateRange, durationLabels, formatDays, formatTime } from '../features/leave/shared'

export type LeaveReceiptApprover = {
  role: Approver
  role_label?: string
  name?: string | null
  status: 'pending' | 'approved' | 'rejected'
  acted_at: string | null
}

export type LeavePdfStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'cancelled' | 'cancel_requested' | 'completed'

export type LeavePdfMeta = {
  title: string
  badgeText: string
  statusLabel: string
  filename: string
  badgeBg: [number, number, number]
  badgeFg: [number, number, number]
}

export type LeaveReceiptData = {
  request_code: string
  status?: LeavePdfStatus
  employee_name: string
  employee_code?: string | null
  business_unit_name?: string | null
  start_date: string
  end_date: string
  duration_type: Duration
  working_days: number
  reason?: string | null
  approvals: LeaveReceiptApprover[]
}

export function getLeavePdfMeta(status: LeavePdfStatus = 'approved', requestCode: string): LeavePdfMeta {
  const safeCode = (requestCode || 'DRAF').replace(/[^a-zA-Z0-9_-]/g, '_')
  switch (status) {
    case 'draft':
      return {
        title: 'Draf Pengajuan Cuti Tahunan',
        badgeText: 'Status: Draf (Belum Dikirim)',
        statusLabel: 'Draf (Belum Dikirim)',
        filename: `Draf-Cuti-${safeCode}.pdf`,
        badgeBg: [224, 231, 255],
        badgeFg: [55, 48, 163],
      }
    case 'pending':
      return {
        title: 'Draf Pengajuan Cuti Tahunan',
        badgeText: 'Status: Menunggu Persetujuan',
        statusLabel: 'Menunggu Persetujuan',
        filename: `Draf-Cuti-${safeCode}.pdf`,
        badgeBg: [254, 243, 199],
        badgeFg: [146, 64, 14],
      }
    case 'cancel_requested':
      return {
        title: 'Draf Pengajuan Cuti Tahunan',
        badgeText: 'Status: Pembatalan Diajukan',
        statusLabel: 'Pembatalan Diajukan',
        filename: `Draf-Cuti-${safeCode}.pdf`,
        badgeBg: [254, 243, 199],
        badgeFg: [146, 64, 14],
      }
    case 'rejected':
      return {
        title: 'Ringkasan Pengajuan Cuti Tahunan',
        badgeText: 'Status: Ditolak',
        statusLabel: 'Ditolak',
        filename: `Ringkasan-Cuti-${safeCode}.pdf`,
        badgeBg: [254, 226, 226],
        badgeFg: [153, 27, 27],
      }
    case 'cancelled':
      return {
        title: 'Ringkasan Pengajuan Cuti Tahunan',
        badgeText: 'Status: Dibatalkan',
        statusLabel: 'Dibatalkan',
        filename: `Ringkasan-Cuti-${safeCode}.pdf`,
        badgeBg: [241, 245, 249],
        badgeFg: [71, 85, 105],
      }
    case 'approved':
    case 'completed':
    default:
      return {
        title: 'Bukti Persetujuan Cuti Tahunan',
        badgeText: 'Status: Disetujui',
        statusLabel: 'Disetujui',
        filename: `Bukti-Cuti-${safeCode}.pdf`,
        badgeBg: [220, 252, 231],
        badgeFg: [22, 101, 52],
      }
  }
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
  const meta = getLeavePdfMeta(data.status, data.request_code)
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
  doc.text(meta.title, 18, 24)
  doc.setFontSize(10)
  doc.text(data.request_code, 192, 24, { align: 'right' })

  // Reset body text color
  doc.setTextColor(23, 32, 51)
  let y = 46

  // Status badge pill
  doc.setFontSize(10)
  doc.setFont('helvetica', 'bold')
  const badgeWidth = Math.max(42, doc.getTextWidth(meta.badgeText) + 10)
  doc.setFillColor(...meta.badgeBg)
  doc.roundedRect(18, y - 6, badgeWidth, 9, 2, 2, 'F')
  doc.setTextColor(...meta.badgeFg)
  doc.text(meta.badgeText, 23, y)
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
    ['Status', meta.statusLabel],
  ]
  if (data.reason?.trim()) {
    rows.push(['Alasan', data.reason.trim()])
  }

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
    doc.text(
      data.status === 'draft'
        ? 'Draf ini belum dikirim sehingga belum memiliki riwayat persetujuan.'
        : 'Persetujuan eksekutif tercatat otomatis saat pengajuan dikirim.',
      18,
      y,
    )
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
  const meta = getLeavePdfMeta(data.status, data.request_code)
  await downloadBlob(blob, meta.filename)
}
