import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { createAbsentaServer } from '../../supabase/functions/_shared/absenta-mcp/server.ts'

const dates = { start_date: '2030-01-07', end_date: '2030-01-07' }
const submission = { ...dates, duration_type: 'full_day', reason: 'TEST-ABS-CUTI', confirm: true }
const requestId = '10000000-0000-4000-8000-000000000001'
const approvalId = '20000000-0000-4000-8000-000000000002'

async function withServer(rpc: ReturnType<typeof vi.fn>, fn: (client: Client) => Promise<void>) {
  const server = createAbsentaServer(rpc)
  const client = new Client({ name: 'TEST-ABS-VITEST', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  try {
    await client.connect(clientTransport)
    await fn(client)
  } finally {
    await client.close()
    await server.close()
  }
}

describe('kontrak MCP Absenta', () => {
  it('menerapkan default durasi pada pratinjau', async () => {
    const rpc = vi.fn().mockResolvedValue({ working_days: 1 })
    const server = createAbsentaServer(rpc)
    const client = new Client({ name: 'TEST-ABS-VITEST', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    try {
      await client.connect(clientTransport)
      const result = await client.callTool({ name: 'absenta_preview_leave', arguments: dates })
      expect(result.isError).toBe(false)
      expect(rpc).toHaveBeenCalledWith('fn_mcp_preview_leave', {
        p_start: dates.start_date, p_end: dates.end_date, p_duration: 'full_day',
      })
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('menolak input asing, tanggal salah, dan konfirmasi yang bukan boolean true sebelum RPC', async () => {
    const rpc = vi.fn()
    await withServer(rpc, async (client) => {
      for (const args of [
        { ...submission, confirm: false },
        { ...submission, confirm: undefined },
        { ...submission, confirm: 'true' },
        { ...submission, start_date: '2030-02-30' },
        { ...submission, employee_id: requestId },
      ]) {
        expect((await client.callTool({ name: 'absenta_submit_leave', arguments: args })).isError).toBe(true)
      }
      expect((await client.callTool({
        name: 'absenta_cancel_leave', arguments: { request_id: requestId, confirm: false },
      })).isError).toBe(true)
      expect(rpc).not.toHaveBeenCalled()
    })
  })

  it('MCP2-01: memanggil fn_mcp_my_leaves dengan argumen default dan filter', async () => {
    const rpc = vi.fn().mockResolvedValue([])
    await withServer(rpc, async (client) => {
      const def = await client.callTool({ name: 'absenta_list_my_leaves', arguments: {} })
      expect(def.isError).toBe(false)
      expect(rpc).toHaveBeenNthCalledWith(1, 'fn_mcp_my_leaves', {
        p_status: undefined, p_year: undefined, p_limit: undefined,
      })

      const filtered = await client.callTool({
        name: 'absenta_list_my_leaves',
        arguments: { status: 'pending', year: 2026, limit: 10 },
      })
      expect(filtered.isError).toBe(false)
      expect(rpc).toHaveBeenNthCalledWith(2, 'fn_mcp_my_leaves', {
        p_status: 'pending', p_year: 2026, p_limit: 10,
      })
    })
  })

  it('MCP2-02: menolak input tidak valid pada absenta_list_my_leaves sebelum RPC', async () => {
    const rpc = vi.fn()
    await withServer(rpc, async (client) => {
      for (const args of [
        { status: 'invalid' },
        { limit: 0 },
        { limit: 500 },
        { employee_id: requestId },
      ]) {
        expect((await client.callTool({ name: 'absenta_list_my_leaves', arguments: args })).isError).toBe(true)
      }
      expect(rpc).not.toHaveBeenCalled()
    })
  })

  it('MCP2-03 & MCP2-04: menolak konfirmasi bukan true dan penolakan tanpa catatan sebelum RPC', async () => {
    const rpc = vi.fn()
    await withServer(rpc, async (client) => {
      const falseRes = await client.callTool({
        name: 'absenta_decide_approval',
        arguments: { approval_id: approvalId, decision: 'approved', confirm: false },
      })
      expect(falseRes.isError).toBe(true)
      expect((falseRes.content as Array<{ text: string }>)[0]?.text ?? '').toMatch(/confirm: true/)

      for (const args of [
        { approval_id: approvalId, decision: 'approved', confirm: undefined },
        { approval_id: approvalId, decision: 'approved', confirm: 'true' },
      ]) {
        const res = await client.callTool({ name: 'absenta_decide_approval', arguments: args })
        expect(res.isError).toBe(true)
        const text = (res.content as Array<{ text: string }>)[0]?.text ?? ''
        expect(text).toMatch(/confirm/i)
      }

      for (const args of [
        { approval_id: approvalId, decision: 'rejected', confirm: true },
        { approval_id: approvalId, decision: 'rejected', note: '   ', confirm: true },
      ]) {
        const res = await client.callTool({ name: 'absenta_decide_approval', arguments: args })
        expect(res.isError).toBe(true)
        if (!('note' in args)) {
          const text = (res.content as Array<{ text: string }>)[0]?.text ?? ''
          expect(text).toMatch(/alasan penolakan/i)
        }
      }
      expect(rpc).not.toHaveBeenCalled()
    })
  })

  it('MCP2-05: menyetujui dan menolak lewat fn_decide_leave dengan p_override false', async () => {
    const rpc = vi.fn().mockResolvedValueOnce('pending').mockResolvedValueOnce('rejected')
    await withServer(rpc, async (client) => {
      const approveRes = await client.callTool({
        name: 'absenta_decide_approval',
        arguments: { approval_id: approvalId, decision: 'approved', confirm: true },
      })
      expect(approveRes.isError).toBe(false)
      expect(rpc).toHaveBeenNthCalledWith(1, 'fn_decide_leave', {
        p_approval: approvalId, p_decision: 'approved', p_note: undefined, p_override: false,
      })

      const rejectRes = await client.callTool({
        name: 'absenta_decide_approval',
        arguments: { approval_id: approvalId, decision: 'rejected', note: 'Bentrok jadwal rilis', confirm: true },
      })
      expect(rejectRes.isError).toBe(false)
      expect(rpc).toHaveBeenNthCalledWith(2, 'fn_decide_leave', {
        p_approval: approvalId, p_decision: 'rejected', p_note: 'Bentrok jadwal rilis', p_override: false,
      })
    })
  })
})
