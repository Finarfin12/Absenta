import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { AuthenticationError, DatabaseError, type Rpc } from './database.ts'

const date = z.iso.date().refine(value => !value.startsWith('0000-'), 'Tahun tanggal minimal 0001.')
const dates = { start_date: date, end_date: date }
const unit = z.string().trim().min(1).max(150).optional().describe('Nama bisnis unit, sesuai nama di Absenta.')
const duration = z.enum(['full_day', 'half_day_morning', 'half_day_afternoon'])
const leaveStatus = z.enum(['pending', 'approved', 'rejected', 'cancelled', 'cancel_requested'])
const reason = z.string().trim().min(1).max(4000)
const calendarInput = z.strictObject({ ...dates, business_unit: unit })
const balanceInput = z.strictObject({
  query: z.string().trim().min(1).max(150).optional().describe('Potongan nama atau kode karyawan.'),
})
const myLeavesInput = z.strictObject({
  status: leaveStatus.optional(),
  year: z.number().int().min(1).max(9999).optional(),
  limit: z.number().int().min(1).max(100).optional(),
})
const pendingInput = z.strictObject({ role: z.enum(['am', 'pm', 'hr', 'gm']).optional(), business_unit: unit })
const monthlyInput = z.strictObject({
  year: z.number().int().min(1).max(9999),
  month: z.number().int().min(1).max(12),
  business_unit: unit,
})
const previewInput = z.strictObject({ ...dates, duration_type: duration.default('full_day') })
const submitInput = z.strictObject({ ...dates, duration_type: duration, reason, confirm: z.boolean() })
const cancelInput = z.strictObject({ request_id: z.uuid(), reason: reason.optional(), confirm: z.boolean() })
const decideApprovalInput = z.strictObject({
  approval_id: z.uuid(),
  decision: z.enum(['approved', 'rejected']),
  note: reason.optional(),
  confirm: z.boolean(),
})
const readOnly = { readOnlyHint: true, openWorldHint: false }
const personalWrite = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }

function toolResult(value: unknown, isError = false) {
  return { isError, content: [{ type: 'text' as const, text: JSON.stringify(value) }] }
}

function dateArgs(input: { start_date: string; end_date: string; duration_type?: string }) {
  return { p_start: input.start_date, p_end: input.end_date, p_duration: input.duration_type }
}

export function createAbsentaServer(rpc: Rpc) {
  const server = new McpServer({ name: 'absenta', version: '0.1.0' })
  async function run(name: string, args: Record<string, unknown>, mutation = false) {
    try {
      return toolResult(await rpc(name, args))
    } catch (error) {
      if (error instanceof AuthenticationError) return toolResult({ error: error.message }, true)
      if (error instanceof DatabaseError) {
        if (error.code === '42501') return toolResult({ error: 'Akses ditolak.' }, true)
        if (error.code === 'P0002') {
          return toolResult({ error: 'Pengajuan milik Anda tidak ditemukan atau data konfigurasi belum lengkap.' }, true)
        }
        if (['22023', '23514'].includes(error.code)) return toolResult({ error: error.message }, true)
      }
      return toolResult({ error: mutation
        ? 'Hasil perubahan belum dapat diverifikasi. Periksa riwayat di Absenta sebelum mencoba lagi.'
        : 'Data Absenta tidak dapat dimuat.' }, true)
    }
  }
  const confirmationRequired = () => toolResult({
    error: 'Minta persetujuan pengguna, lalu panggil kembali dengan confirm: true.',
  }, true)

  server.registerTool('absenta_get_calendar', {
    description: 'Lihat jadwal cuti dan hari libur pada rentang sampai 43 hari kalender.',
    inputSchema: calendarInput,
    annotations: readOnly,
  }, ({ start_date, end_date, business_unit }: z.output<typeof calendarInput>) =>
    run('fn_mcp_calendar', { p_start: start_date, p_end: end_date, p_unit: business_unit }))

  server.registerTool('absenta_get_employee_balance', {
    description: 'Lihat saldo dan ringkasan buku besar tahun berjalan sesuai hak akses.',
    inputSchema: balanceInput,
    annotations: readOnly,
  }, ({ query }: z.output<typeof balanceInput>) => run('fn_mcp_employee_balance', { p_query: query }))

  server.registerTool('absenta_list_my_leaves', {
    description: 'Lihat daftar dan status pengajuan cuti pribadi milik pengguna sesi beserta request_id dan riwayat persetujuan.',
    inputSchema: myLeavesInput,
    annotations: readOnly,
  }, ({ status, year, limit }: z.output<typeof myLeavesInput>) =>
    run('fn_mcp_my_leaves', { p_status: status, p_year: year, p_limit: limit }))

  server.registerTool('absenta_list_pending_approvals', {
    description: 'Lihat langkah persetujuan yang ditugaskan atau didelegasikan kepada Anda, termasuk approval_id untuk digunakan pada absenta_decide_approval dan penanda urutan ready.',
    inputSchema: pendingInput,
    annotations: readOnly,
  }, ({ role, business_unit }: z.output<typeof pendingInput>) => run('fn_mcp_pending_approvals', { p_role: role, p_unit: business_unit }))

  server.registerTool('absenta_get_monthly_summary', {
    description: 'Hitung pengajuan yang beririsan dengan bulan dan hari kerja di bulan itu, dikelompokkan per unit dan status.',
    inputSchema: monthlyInput,
    annotations: readOnly,
  }, ({ year, month, business_unit }: z.output<typeof monthlyInput>) =>
    run('fn_mcp_monthly_summary', { p_year: year, p_month: month, p_unit: business_unit }))

  server.registerTool('absenta_preview_leave', {
    description: 'Pratinjau cuti pribadi, hari kerja, bentrok se-unit, proyeksi saldo, dan jalur penyetuju.',
    inputSchema: previewInput,
    annotations: readOnly,
  }, (input: z.output<typeof previewInput>) => run('fn_mcp_preview_leave', dateArgs(input)))

  server.registerTool('absenta_submit_leave', {
    description: 'Ajukan cuti tahunan milik pengguna sesi. Wajib mendapat persetujuan eksplisit pengguna sebelum memakai confirm: true.',
    inputSchema: submitInput,
    annotations: personalWrite,
  }, (input: z.output<typeof submitInput>) => input.confirm === true
    ? run('fn_submit_leave', { ...dateArgs(input), p_reason: input.reason }, true)
    : confirmationRequired())

  server.registerTool('absenta_cancel_leave', {
    description: 'Batalkan pengajuan pribadi. Cuti approved sebelum mulai membutuhkan alasan dan masuk antrean pembatalan. Wajib mendapat persetujuan eksplisit pengguna.',
    inputSchema: cancelInput,
    annotations: personalWrite,
  }, (input: z.output<typeof cancelInput>) => input.confirm === true
    ? run('fn_request_leave_cancellation', { p_request: input.request_id, p_reason: input.reason }, true)
    : confirmationRequired())

  server.registerTool('absenta_decide_approval', {
    description: 'Setujui atau tolak langkah persetujuan cuti sesuai approval_id dari antrean. Wajib persetujuan eksplisit pengguna (confirm: true); alasan (note) wajib saat decision bernilai rejected.',
    inputSchema: decideApprovalInput,
    annotations: personalWrite,
  }, (input: z.output<typeof decideApprovalInput>) => {
    if (input.confirm !== true) return confirmationRequired()
    if (input.decision === 'rejected' && !input.note) {
      return toolResult({ error: 'Isi alasan penolakan pada parameter note.' }, true)
    }
    return run('fn_decide_leave', {
      p_approval: input.approval_id,
      p_decision: input.decision,
      p_note: input.note,
      p_override: false,
    }, true)
  })

  return server
}
