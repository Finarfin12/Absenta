import { describe, expect, it } from 'vitest'
import { getLeavePdfMeta } from './leaveReceiptPdf'

describe('getLeavePdfMeta (V111-08)', () => {
  it('returns draft metadata for unsent drafts', () => {
    const meta = getLeavePdfMeta('draft', 'DRAF')
    expect(meta.title).toBe('Draf Pengajuan Cuti Tahunan')
    expect(meta.badgeText).toBe('Status: Draf (Belum Dikirim)')
    expect(meta.filename).toBe('Draf-Cuti-DRAF.pdf')
  })

  it('returns draft metadata for pending and cancel_requested statuses', () => {
    const pending = getLeavePdfMeta('pending', 'CT-2026-001')
    expect(pending.title).toBe('Draf Pengajuan Cuti Tahunan')
    expect(pending.badgeText).toBe('Status: Menunggu Persetujuan')
    expect(pending.filename).toBe('Draf-Cuti-CT-2026-001.pdf')

    const cancelReq = getLeavePdfMeta('cancel_requested', 'CT-2026-002')
    expect(cancelReq.title).toBe('Draf Pengajuan Cuti Tahunan')
    expect(cancelReq.badgeText).toBe('Status: Pembatalan Diajukan')
    expect(cancelReq.filename).toBe('Draf-Cuti-CT-2026-002.pdf')
  })

  it('returns proof metadata for approved and completed statuses', () => {
    const approved = getLeavePdfMeta('approved', 'CT-2026-003')
    expect(approved.title).toBe('Bukti Persetujuan Cuti Tahunan')
    expect(approved.badgeText).toBe('Status: Disetujui')
    expect(approved.filename).toBe('Bukti-Cuti-CT-2026-003.pdf')

    const completed = getLeavePdfMeta('completed', 'CT-2026-004')
    expect(completed.title).toBe('Bukti Persetujuan Cuti Tahunan')
    expect(completed.filename).toBe('Bukti-Cuti-CT-2026-004.pdf')
  })

  it('returns summary metadata for rejected and cancelled statuses and sanitizes filename', () => {
    const rejected = getLeavePdfMeta('rejected', 'CT/2026 005')
    expect(rejected.title).toBe('Ringkasan Pengajuan Cuti Tahunan')
    expect(rejected.badgeText).toBe('Status: Ditolak')
    expect(rejected.filename).toBe('Ringkasan-Cuti-CT_2026_005.pdf')

    const cancelled = getLeavePdfMeta('cancelled', 'CT-2026-006')
    expect(cancelled.title).toBe('Ringkasan Pengajuan Cuti Tahunan')
    expect(cancelled.badgeText).toBe('Status: Dibatalkan')
    expect(cancelled.filename).toBe('Ringkasan-Cuti-CT-2026-006.pdf')
  })
})
