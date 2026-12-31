import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn<(fn: string, args?: unknown) => Promise<{ error: unknown }>>(),
  openUpdateDownloadUrl: vi.fn(async () => {}),
}))

const hookState = {
  slots: [] as unknown[],
  cursor: 0,
}

vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) => {
      const idx = hookState.cursor++
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      }
      const setState = (updater: unknown) => {
        const current = hookState.slots[idx]
        hookState.slots[idx] = typeof updater === 'function' ? (updater as (value: unknown) => unknown)(current) : updater
      }
      return [hookState.slots[idx], setState]
    },
  }
})

vi.mock('../../lib/account', () => ({
  supabase: {
    rpc: mocks.rpc,
  },
}))

vi.mock('../../lib/updater', () => ({
  openUpdateDownloadUrl: mocks.openUpdateDownloadUrl,
}))

import { NotificationCenter } from './NotificationCenter'
import { hasUnreadDbUpdate, notificationRoute } from './routes'
import type { Notification } from './useNotifications'

const sampleUuid = '11111111-2222-3333-4444-555555555555'

type ElementNode = { type?: unknown; props?: Record<string, unknown> }

function walkTree(node: unknown, visitor: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visitor)
    return
  }
  const el = node as ElementNode
  visitor(el)
  if (el.props && 'children' in el.props) walkTree(el.props.children, visitor)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  return el.props && 'children' in el.props ? collectText(el.props.children) : ''
}

function findAll(tree: unknown, predicate: (el: ElementNode) => boolean): ElementNode[] {
  const found: ElementNode[] = []
  walkTree(tree, el => {
    if (predicate(el)) found.push(el)
  })
  return found
}

function renderCenter(props: Parameters<typeof NotificationCenter>[0]) {
  hookState.slots = []
  hookState.cursor = 0
  return NotificationCenter(props)
}

describe('notificationRoute (NUI-01)', () => {
  it('routes app_update and holiday_announcement without requiring UUID', () => {
    expect(notificationRoute(null, 'app_update')).toBe('#/pengaturan')
    expect(notificationRoute('', 'app_update')).toBe('#/pengaturan')
    expect(notificationRoute(null, 'holiday_announcement')).toBe('#/beranda')
    expect(notificationRoute('', 'holiday_announcement')).toBe('#/beranda')
  })

  it('keeps leave notification routes intact for valid UUIDs', () => {
    expect(notificationRoute(sampleUuid, 'approval_needed')).toBe(`#/persetujuan/${sampleUuid}`)
    expect(notificationRoute(sampleUuid, 'approval_reminder')).toBe(`#/persetujuan/${sampleUuid}`)
    expect(notificationRoute(sampleUuid, 'info_notice')).toBe(`#/persetujuan/${sampleUuid}`)
    expect(notificationRoute(sampleUuid, 'cancel_requested')).toBe(`#/pembatalan/${sampleUuid}`)
    expect(notificationRoute(sampleUuid, 'status_changed')).toBe(`#/leave/${sampleUuid}`)
  })

  it('returns null for unknown types without a valid UUID', () => {
    expect(notificationRoute(null, 'unknown_type')).toBeNull()
    expect(notificationRoute('', 'approval_needed')).toBeNull()
    expect(notificationRoute('not-a-uuid', 'status_changed')).toBeNull()
  })
})

describe('hasUnreadDbUpdate & NotificationCenter links (NUI-02)', () => {
  const baseRow = (overrides: Partial<Notification>): Notification => ({
    id: 'n-1',
    title: 'Pembaruan Absenta v0.1.8 tersedia',
    body: 'Silakan perbarui aplikasi.',
    type: 'app_update',
    reference_request_id: null,
    is_read: false,
    created_at: '2026-12-31T03:00:00Z',
    ...overrides,
  })

  it('detects matching unread app_update DB rows to avoid double-counting badge', () => {
    expect(hasUnreadDbUpdate([baseRow({})], '0.1.8')).toBe(true)
    expect(hasUnreadDbUpdate([baseRow({ is_read: true })], '0.1.8')).toBe(false)
    expect(hasUnreadDbUpdate([baseRow({ title: 'Pembaruan Absenta v0.1.7 tersedia' })], '0.1.8')).toBe(false)
    expect(hasUnreadDbUpdate([baseRow({ type: 'holiday_announcement' })], '0.1.8')).toBe(false)
    expect(hasUnreadDbUpdate(undefined, '0.1.8')).toBe(false)
    expect(hasUnreadDbUpdate([baseRow({})], undefined)).toBe(false)
  })

  it('renders app_update and holiday_announcement as active links whether read or unread', () => {
    const rows: Notification[] = [
      baseRow({ id: 'u-unread', type: 'app_update', is_read: false }),
      baseRow({ id: 'u-read', type: 'app_update', is_read: true }),
      baseRow({ id: 'h-unread', type: 'holiday_announcement', title: 'Libur Tahun Baru', is_read: false }),
      baseRow({ id: 'h-read', type: 'holiday_announcement', title: 'Libur Natal', is_read: true }),
    ]
    const tree = renderCenter({
      rows,
      unread: 2,
      unreadOnly: false,
      setUnreadOnly: vi.fn(),
      loadMore: vi.fn(),
      more: false,
      error: false,
      refresh: vi.fn(),
    })
    const links = findAll(tree, el => el.type === 'a' && el.props?.className === 'notification-item')
    expect(links.map(link => link.props?.href)).toEqual([
      '#/pengaturan',
      '#/pengaturan',
      '#/beranda',
      '#/beranda',
    ])
  })
})

describe('NotificationCenter clear read button (NUI-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.rpc.mockResolvedValue({ error: null })
  })

  it('disables "Hapus yang dibaca" when no read notifications exist', () => {
    const unreadOnlyRow: Notification = {
      id: 'n-unread',
      title: 'Cuti diajukan',
      body: 'Menunggu persetujuan',
      type: 'approval_needed',
      reference_request_id: sampleUuid,
      is_read: false,
      created_at: '2026-12-31T03:00:00Z',
    }
    const tree = renderCenter({
      rows: [unreadOnlyRow],
      unread: 1,
      unreadOnly: false,
      setUnreadOnly: vi.fn(),
      loadMore: vi.fn(),
      more: false,
      error: false,
      refresh: vi.fn(),
    })
    const clearBtn = findAll(tree, el => collectText(el).trim() === 'Hapus yang dibaca')[0]
    expect(clearBtn).toBeDefined()
    expect(clearBtn.props?.disabled).toBe(true)
  })

  it('calls fn_clear_read_notifications RPC and refreshes when clicked', async () => {
    const refresh = vi.fn()
    const readRow: Notification = {
      id: 'n-read',
      title: 'Pembaruan Absenta v0.1.7 tersedia',
      body: 'Sudah dibaca',
      type: 'app_update',
      reference_request_id: null,
      is_read: true,
      created_at: '2026-12-31T03:00:00Z',
    }
    const tree = renderCenter({
      rows: [readRow],
      unread: 0,
      unreadOnly: false,
      setUnreadOnly: vi.fn(),
      loadMore: vi.fn(),
      more: false,
      error: false,
      refresh,
    })
    const clearBtn = findAll(tree, el => collectText(el).trim() === 'Hapus yang dibaca')[0]
    expect(clearBtn).toBeDefined()
    expect(clearBtn.props?.disabled).toBe(false)
    await (clearBtn.props!.onClick as () => void | Promise<void>)()
    await Promise.resolve()
    await Promise.resolve()

    expect(mocks.rpc).toHaveBeenCalledWith('fn_clear_read_notifications')
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
