import { describe, expect, it } from 'vitest'
import { approverOnLeaveLabel, approverRoleLabel } from './ReviewQueue'
import { generateLeaveReceiptPdf } from '../../lib/leaveReceiptPdf'

describe('Label approver dinamis', () => {
  it('menampilkan assigned_job_title untuk tahap am bila tersedia', () => {
    expect(approverRoleLabel({ role: 'am', assigned_job_title: 'Marketing Manager' })).toBe('Marketing Manager')
    expect(approverRoleLabel({ role: 'am', assigned_job_title: '  Marketing Lead  ' })).toBe('Marketing Lead')
  })

  it('fallback ke AM bila assigned_job_title kosong atau null', () => {
    expect(approverRoleLabel({ role: 'am', assigned_job_title: null })).toBe('AM')
    expect(approverRoleLabel({ role: 'am', assigned_job_title: '   ' })).toBe('AM')
    expect(approverRoleLabel({ role: 'am' })).toBe('AM')
  })

  it('tetap memakai label peran standar untuk pm, hr, dan gm', () => {
    expect(approverRoleLabel({ role: 'pm', assigned_job_title: 'Marketing Manager' })).toBe('PM Unit')
    expect(approverRoleLabel({ role: 'hr', assigned_job_title: 'HR Manager' })).toBe('HR')
    expect(approverRoleLabel({ role: 'gm', assigned_job_title: 'General Manager' })).toBe('GM')
  })

  it('membuat badge sedang cuti dinamis untuk tahap am', () => {
    expect(approverOnLeaveLabel({ role: 'am', assigned_job_title: 'Marketing Manager' })).toBe('Marketing Manager sedang cuti')
    expect(approverOnLeaveLabel({ role: 'am', assigned_job_title: null })).toBe('AM sedang cuti')
    expect(approverOnLeaveLabel({ role: 'pm', assigned_job_title: 'Marketing Manager' })).toBe('PM sedang cuti')
  })
})

describe('PDF bukti cuti dengan role_label', () => {
  it('mencetak PDF dengan role_label kustom tanpa error', async () => {
    const blob = await generateLeaveReceiptPdf({
      request_code: 'TEST-RJ-001',
      employee_name: 'Staf Marketing',
      business_unit_name: 'Canvas',
      start_date: '2026-12-31',
      end_date: '2026-12-31',
      duration_type: 'full_day',
      working_days: 1,
      approvals: [
        { role: 'am', role_label: 'Marketing Manager', name: 'Budi MM', status: 'approved', acted_at: '2026-12-30T08:00:00Z' },
        { role: 'pm', name: 'Siti PM', status: 'approved', acted_at: '2026-12-30T09:00:00Z' },
        { role: 'hr', name: 'Dina HR', status: 'approved', acted_at: '2026-12-30T10:00:00Z' },
        { role: 'gm', name: 'Andi GM', status: 'approved', acted_at: '2026-12-30T11:00:00Z' },
      ],
    })
    expect(blob.size).toBeGreaterThan(500)
    const text = new TextDecoder('latin1').decode(await blob.arrayBuffer())
    expect(text).toContain('Marketing')
    expect(text).toContain('Manager')
    expect(text).toContain('(PM Unit) Tj')
    expect(text).not.toContain('(AM) Tj')
  })
})
