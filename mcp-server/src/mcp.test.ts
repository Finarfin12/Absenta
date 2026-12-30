import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { createAbsentaServer } from '../../supabase/functions/_shared/absenta-mcp/server.ts'

const dates = { start_date: '2030-01-07', end_date: '2030-01-07' }
const submission = { ...dates, duration_type: 'full_day', reason: 'TEST-ABS-CUTI', confirm: true }
const requestId = '10000000-0000-4000-8000-000000000001'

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
    const server = createAbsentaServer(rpc)
    const client = new Client({ name: 'TEST-ABS-VITEST', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await server.connect(serverTransport)
    try {
      await client.connect(clientTransport)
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
    } finally {
      await client.close()
      await server.close()
    }
  })
})
