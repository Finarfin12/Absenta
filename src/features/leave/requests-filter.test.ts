import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const eqCalls: [string, unknown][] = []
  const result = { data: [], error: null }
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn((column: string, value: unknown) => {
      eqCalls.push([column, value])
      return chain
    }),
    order: vi.fn(() => chain),
    range: vi.fn(() => chain),
    abortSignal: vi.fn(() => chain),
    overrideTypes: vi.fn(async () => result),
  }
  return {
    eqCalls,
    from: vi.fn(() => chain),
  }
})

vi.mock('../../lib/account', () => ({
  supabase: { from: mocks.from },
}))

import { listRequests } from '../../lib/leave-api'

describe('V19-03 listRequests status filter', () => {
  beforeEach(() => {
    mocks.eqCalls.length = 0
    vi.clearAllMocks()
  })

  it('adds .eq("status", status) when status is provided', async () => {
    const controller = new AbortController()
    await listRequests('emp-1', 0, controller.signal, 'approved')

    expect(mocks.eqCalls).toEqual([
      ['employee_id', 'emp-1'],
      ['status', 'approved'],
    ])
  })

  it('omits status filter when status is null or omitted', async () => {
    const controller = new AbortController()
    await listRequests('emp-1', 0, controller.signal, null)
    expect(mocks.eqCalls).toEqual([['employee_id', 'emp-1']])

    mocks.eqCalls.length = 0
    await listRequests('emp-1', 0, controller.signal)
    expect(mocks.eqCalls).toEqual([['employee_id', 'emp-1']])
  })
})
