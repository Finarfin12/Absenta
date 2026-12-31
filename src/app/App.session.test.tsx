import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Preferences, Profile } from '../lib/account'

type AuthListener = (event: string, session: { user: { id: string } } | null) => void

const mocks = vi.hoisted(() => ({
  authListener: null as AuthListener | null,
  unsubscribe: vi.fn(),
  loadProfile: vi.fn<(authId: string) => Promise<Profile | null>>(),
  registerDevice: vi.fn<() => Promise<string>>(),
  refreshSession: vi.fn<() => Promise<{ data: { session: { user: { id: string } } | null }; error: unknown }>>(),
  signOut: vi.fn<(opts?: { scope?: string }) => Promise<{ error: unknown }>>(),
  rpc: vi.fn<(fn: string, args?: unknown) => Promise<{ error: unknown }>>(),
  checkForAppUpdate: vi.fn<(opts?: { silent?: boolean }) => Promise<unknown>>(async () => null),
}))

type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; ref: { current: unknown } }
  | { kind: 'effect'; deps: unknown[] | undefined; cleanup: (() => void) | void; pending?: () => (() => void) | void }

const hookState = {
  slots: [] as HookSlot[],
  cursor: 0,
  dirty: false,
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next) return true
  if (prev.length !== next.length) return true
  return prev.some((value, index) => !Object.is(value, next[index]))
}

vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) => {
      const idx = hookState.cursor++
      let slot = hookState.slots[idx]
      if (!slot) {
        const value = typeof initial === 'function' ? (initial as () => unknown)() : initial
        slot = { kind: 'state', value }
        hookState.slots[idx] = slot
      }
      const setState = (updater: unknown) => {
        const current = (hookState.slots[idx] as { kind: 'state'; value: unknown }).value
        const next = typeof updater === 'function' ? (updater as (value: unknown) => unknown)(current) : updater
        if (!Object.is(current, next)) {
          ;(hookState.slots[idx] as { kind: 'state'; value: unknown }).value = next
          hookState.dirty = true
        }
      }
      return [(slot as { kind: 'state'; value: unknown }).value, setState]
    },
    useRef: (initial: unknown) => {
      const idx = hookState.cursor++
      let slot = hookState.slots[idx]
      if (!slot) {
        slot = { kind: 'ref', ref: { current: initial } }
        hookState.slots[idx] = slot
      }
      return (slot as { kind: 'ref'; ref: { current: unknown } }).ref
    },
    useEffect: (effect: () => (() => void) | void, deps?: unknown[]) => {
      const idx = hookState.cursor++
      const slot = hookState.slots[idx]
      if (!slot) {
        hookState.slots[idx] = { kind: 'effect', deps, cleanup: undefined, pending: effect }
        return
      }
      const effectSlot = slot as Extract<HookSlot, { kind: 'effect' }>
      if (depsChanged(effectSlot.deps, deps)) {
        effectSlot.deps = deps
        effectSlot.pending = effect
      }
    },
  }
})

vi.mock('../lib/account', () => ({
  canManageAdministration: (profile: Profile) => profile.role === 'hr' || profile.isSuperAdmin,
  loadProfile: mocks.loadProfile,
  registerDevice: mocks.registerDevice,
  supabase: {
    auth: {
      onAuthStateChange: (cb: AuthListener) => {
        mocks.authListener = cb
        return { data: { subscription: { unsubscribe: mocks.unsubscribe } } }
      },
      refreshSession: mocks.refreshSession,
      signOut: mocks.signOut,
    },
    rpc: mocks.rpc,
  },
}))

vi.mock('../lib/updater', () => ({
  checkForAppUpdate: mocks.checkForAppUpdate,
  openUpdateDownloadUrl: vi.fn(async () => {}),
}))

vi.mock('./theme', () => ({
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
}))

vi.mock('../features/notifications/useNotifications', () => ({
  pageSize: 20,
  useNotifications: () => ({ rows: [], unread: 0, error: '', refresh: vi.fn() }),
}))

vi.mock('../features/notifications/native', () => ({
  useNativeNotifications: vi.fn(),
}))

import { App, UPDATE_CHECK_INTERVAL_MS } from './App'
import { ACCOUNT_CACHE_KEY, readAccountCache, writeAccountCache } from '../lib/sessionCache'
import { Settings } from '../features/settings/Settings'
import { Profile as ProfilePage } from '../features/profile/Profile'

const profileU1: Profile = {
  id: 'emp-1',
  full_name: 'Siti Aminah',
  employee_code: 'EMP-010',
  role: 'staff',
  isSuperAdmin: false,
  notification_preferences: { inapp: true, windows: true, android: true },
  job_titles: { name: 'Staf', requires_am_approval: true },
  business_units: { name: 'Operasional' },
}

const profileU1Updated: Profile = {
  ...profileU1,
  full_name: 'Siti Aminah (Segar)',
}

const profileU2: Profile = {
  ...profileU1,
  id: 'emp-2',
  full_name: 'Andi Wijaya',
  employee_code: 'EMP-020',
}

function createMemoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
    clear: () => { store.clear() },
    get length() { return store.size },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
  }
}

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

function findElement(tree: unknown, predicate: (el: ElementNode) => boolean): ElementNode | null {
  let found: ElementNode | null = null
  walkTree(tree, el => {
    if (!found && predicate(el)) found = el
  })
  return found
}

function createHarness(initialHash = '#/') {
  hookState.slots = []
  hookState.cursor = 0
  hookState.dirty = false

  const windowListeners = new Map<string, Set<EventListener>>()
  const docListeners = new Map<string, Set<EventListener>>()
  const timers = new Map<number, { fn: () => void; interval: boolean; delay?: number }>()
  let nextTimerId = 1

  const fakeWindow = {
    location: { hash: initialHash },
    localStorage: globalThis.localStorage,
    scrollTo: vi.fn(),
    addEventListener: (type: string, cb: EventListener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set())
      windowListeners.get(type)!.add(cb)
    },
    removeEventListener: (type: string, cb: EventListener) => {
      windowListeners.get(type)?.delete(cb)
    },
    setTimeout: (fn: () => void) => {
      const id = nextTimerId++
      timers.set(id, { fn, interval: false })
      return id
    },
    clearTimeout: (id?: number) => {
      if (id !== undefined) timers.delete(id)
    },
    setInterval: (fn: () => void, delay?: number) => {
      const id = nextTimerId++
      timers.set(id, { fn, interval: true, delay })
      return id
    },
    clearInterval: (id?: number) => {
      if (id !== undefined) timers.delete(id)
    },
  }

  const fakeDocument = {
    title: '',
    visibilityState: 'visible',
    getElementById: () => ({ focus: vi.fn() }),
    addEventListener: (type: string, cb: EventListener) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set())
      docListeners.get(type)!.add(cb)
    },
    removeEventListener: (type: string, cb: EventListener) => {
      docListeners.get(type)?.delete(cb)
    },
  }

  vi.stubGlobal('window', fakeWindow)
  vi.stubGlobal('document', fakeDocument)

  let lastTree: unknown = null

  function render() {
    hookState.cursor = 0
    hookState.dirty = false
    lastTree = App()
    return lastTree
  }

  function flushEffects() {
    for (const slot of hookState.slots) {
      if (slot.kind === 'effect' && slot.pending) {
        const run = slot.pending
        slot.pending = undefined
        if (typeof slot.cleanup === 'function') slot.cleanup()
        slot.cleanup = run()
      }
    }
  }

  function settle() {
    for (let i = 0; i < 6; i++) {
      render()
      flushEffects()
      if (!hookState.dirty) break
    }
    return lastTree
  }

  async function flushMicrotasks() {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  }

  async function runTimeouts() {
    const due = Array.from(timers.entries()).filter(([, item]) => !item.interval)
    for (const [id, item] of due) {
      timers.delete(id)
      item.fn()
    }
    await flushMicrotasks()
  }

  async function emitVisibility(state: 'visible' | 'hidden') {
    fakeDocument.visibilityState = state
    for (const cb of docListeners.get('visibilitychange') ?? []) {
      cb(new Event('visibilitychange'))
    }
    await flushMicrotasks()
  }

  async function runIntervals(delay?: number) {
    const due = Array.from(timers.values()).filter(item => item.interval && (delay === undefined || item.delay === delay))
    for (const item of due) item.fn()
    await flushMicrotasks()
  }

  function cleanup() {
    for (const slot of hookState.slots) {
      if (slot.kind === 'effect' && typeof slot.cleanup === 'function') {
        slot.cleanup()
        slot.cleanup = undefined
      }
    }
  }

  return {
    window: fakeWindow,
    document: fakeDocument,
    windowListeners,
    render,
    flushEffects,
    settle,
    runTimeouts,
    runIntervals,
    flushMicrotasks,
    emitVisibility,
    emitWindow: (type: string) => {
      for (const cb of windowListeners.get(type) ?? []) {
        cb(new Event(type))
      }
    },
    cleanup,
    getTree: () => lastTree,
  }
}

describe('App session persistence & recovery (SC-02..SC-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('localStorage', createMemoryStorage())
    mocks.authListener = null
    mocks.loadProfile.mockResolvedValue(profileU1)
    mocks.registerDevice.mockResolvedValue('dev-1')
    mocks.refreshSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null })
    mocks.signOut.mockResolvedValue({ error: null })
    mocks.rpc.mockResolvedValue({ error: null })
  })

  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('SC-02: hydrates account immediately from cache on cold start and refreshes in background', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    let resolveRefresh!: (value: Profile | null) => void
    mocks.loadProfile.mockImplementation(() => new Promise(resolve => { resolveRefresh = resolve }))

    const harness = createHarness('#/')
    const firstTree = harness.render()
    const navText = collectText(findElement(firstTree, el => el.type === 'nav'))
    expect(navText).toContain('Profil')
    expect(navText).not.toContain('Masuk')

    harness.flushEffects()
    expect(harness.window.location.hash).toBe('#/beranda')

    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    harness.settle()
    const afterInitial = collectText(findElement(harness.getTree(), el => el.type === 'nav'))
    expect(afterInitial).toContain('Profil')
    expect(afterInitial).not.toContain('Masuk')

    await harness.runTimeouts()
    resolveRefresh(profileU1Updated)
    await harness.flushMicrotasks()
    harness.settle()

    expect(mocks.signOut).not.toHaveBeenCalled()
    expect(readAccountCache()?.profile.full_name).toBe(profileU1Updated.full_name)
    harness.cleanup()
  })

  it('SC-03: auto-redirects from #/masuk to #/beranda when session is active', async () => {
    const harness = createHarness('#/masuk')
    harness.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harness.runTimeouts()
    harness.settle()

    expect(harness.window.location.hash).toBe('#/beranda')
    harness.cleanup()
  })

  it('SC-04: calls refreshSession once when loadProfile returns null and preserves session on recovery', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    mocks.loadProfile
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(profileU1Updated)
    mocks.refreshSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u1' } } }, error: null })

    const harness = createHarness('#/beranda')
    harness.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harness.runTimeouts()
    harness.settle()

    expect(mocks.refreshSession).toHaveBeenCalledTimes(1)
    expect(mocks.loadProfile).toHaveBeenCalledTimes(2)
    expect(mocks.signOut).not.toHaveBeenCalled()
    expect(readAccountCache()?.profile.full_name).toBe(profileU1Updated.full_name)
    harness.cleanup()
  })

  it('SC-05a: signs out and clears cache when loadProfile stays null after refreshSession succeeds', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    mocks.loadProfile.mockResolvedValue(null)
    mocks.refreshSession.mockResolvedValueOnce({ data: { session: { user: { id: 'u1' } } }, error: null })

    const harness = createHarness('#/beranda')
    harness.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harness.runTimeouts()
    harness.settle()

    expect(mocks.refreshSession).toHaveBeenCalledTimes(1)
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    expect(collectText(harness.getTree())).toContain('Sesi telah berakhir atau akun Anda nonaktif.')
    harness.cleanup()
  })

  it('SC-05b: signs out and clears cache when refreshSession returns error', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    mocks.loadProfile.mockResolvedValueOnce(null)
    mocks.refreshSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('refresh failed') })

    const harness = createHarness('#/beranda')
    harness.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harness.runTimeouts()
    harness.settle()

    expect(mocks.refreshSession).toHaveBeenCalledTimes(1)
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    expect(collectText(harness.getTree())).toContain('Sesi telah berakhir atau akun Anda nonaktif.')
    harness.cleanup()
  })

  it('SC-06: preserves cached session on network error and recovers on visibilitychange when account is null', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    mocks.loadProfile.mockRejectedValueOnce(new Error('Network down'))

    const harnessA = createHarness('#/beranda')
    harnessA.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harnessA.runTimeouts()
    harnessA.settle()

    expect(mocks.signOut).not.toHaveBeenCalled()
    expect(collectText(findElement(harnessA.getTree(), el => el.type === 'nav'))).toContain('Profil')
    expect(readAccountCache()?.authId).toBe('u1')
    harnessA.cleanup()

    localStorage.clear()
    mocks.loadProfile
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(profileU1)
    mocks.registerDevice.mockResolvedValueOnce('dev-recovered')

    const harnessB = createHarness('#/beranda')
    harnessB.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u1' } })
    await harnessB.runTimeouts()
    harnessB.settle()

    expect(collectText(findElement(harnessB.getTree(), el => el.type === 'nav'))).toContain('Masuk')
    await harnessB.emitVisibility('visible')
    harnessB.settle()

    expect(collectText(findElement(harnessB.getTree(), el => el.type === 'nav'))).toContain('Profil')
    expect(readAccountCache()?.device).toBe('dev-recovered')
    harnessB.cleanup()
  })

  it('SC-07: clears cache on explicit signOut and on null or mismatched INITIAL_SESSION (zero cross-account leak)', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    const harnessSignOut = createHarness('#/pengaturan')
    harnessSignOut.settle()
    const settingsEl = findElement(harnessSignOut.getTree(), el => el.type === Settings)
    expect(settingsEl).not.toBeNull()
    await (settingsEl!.props!.signOut as () => Promise<void>)()
    harnessSignOut.settle()

    expect(mocks.rpc).toHaveBeenCalledWith('fn_revoke_device', { p_device: 'dev-1' })
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    harnessSignOut.cleanup()

    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    const harnessNull = createHarness('#/beranda')
    harnessNull.settle()
    mocks.authListener?.('INITIAL_SESSION', null)
    harnessNull.settle()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    expect(collectText(findElement(harnessNull.getTree(), el => el.type === 'nav'))).toContain('Masuk')
    harnessNull.cleanup()

    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    let resolveU2!: (value: Profile | null) => void
    mocks.loadProfile.mockImplementationOnce(() => new Promise(resolve => { resolveU2 = resolve }))
    const harnessMismatch = createHarness('#/beranda')
    harnessMismatch.settle()
    mocks.authListener?.('INITIAL_SESSION', { user: { id: 'u2' } })
    harnessMismatch.settle()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    expect(collectText(findElement(harnessMismatch.getTree(), el => el.type === 'nav'))).not.toContain('Profil')

    await harnessMismatch.runTimeouts()
    resolveU2(profileU2)
    await harnessMismatch.flushMicrotasks()
    harnessMismatch.settle()
    expect(readAccountCache()?.authId).toBe('u2')
    expect(readAccountCache()?.profile.id).toBe('emp-2')
    harnessMismatch.cleanup()
  })

  it('SC-08: syncs updated notification preferences into localStorage cache', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    const harness = createHarness('#/pengaturan')
    harness.settle()
    const settingsEl = findElement(harness.getTree(), el => el.type === Settings)
    expect(settingsEl).not.toBeNull()

    const nextPrefs: Preferences = { inapp: false, windows: true, android: false }
    ;(settingsEl!.props!.onPreferences as (next: Preferences) => void)(nextPrefs)
    harness.settle()

    expect(readAccountCache()?.profile.notification_preferences).toEqual(nextPrefs)
    harness.cleanup()
  })

  it('NUI-04: shows offline banner on offline event and hides on online event without signOut, and fixes ReviewPages loading text', () => {
    const profileAdmin: Profile = { ...profileU1, role: 'hr', isSuperAdmin: true }
    writeAccountCache({ authId: 'u1', profile: profileAdmin, device: 'dev-1' })
    const harness = createHarness('#/administrasi')
    harness.settle()

    // Typo fix check: ReviewPages Suspense fallback uses ellipsis, not question mark.
    const suspenseEl = findElement(harness.getTree(), el => !!(el.props && 'fallback' in el.props))
    expect(suspenseEl).not.toBeNull()
    const loadingText = collectText(suspenseEl?.props?.fallback)
    expect(loadingText).toContain('Memuat halaman…')
    expect(loadingText).not.toContain('Memuat halaman?')

    // Initially online: no offline banner.
    expect(findElement(harness.getTree(), el => el.props?.className === 'offline-banner')).toBeNull()

    // Go offline: banner appears without signing out.
    harness.emitWindow('offline')
    harness.settle()
    const banner = findElement(harness.getTree(), el => el.props?.className === 'offline-banner')
    expect(banner).not.toBeNull()
    expect(banner?.props?.role).toBe('status')
    expect(collectText(banner)).toBe('Sedang offline. Perubahan akan tersedia setelah koneksi kembali.')
    expect(mocks.signOut).not.toHaveBeenCalled()

    // Back online: banner disappears.
    harness.emitWindow('online')
    harness.settle()
    expect(findElement(harness.getTree(), el => el.props?.className === 'offline-banner')).toBeNull()
    harness.cleanup()
  })

  it('V19-02: re-checks for updates on online event and every 6 hours', async () => {
    mocks.checkForAppUpdate.mockClear()
    const harness = createHarness('#/')
    harness.settle()
    await harness.flushMicrotasks()

    expect(mocks.checkForAppUpdate).toHaveBeenCalledTimes(1)
    expect(mocks.checkForAppUpdate).toHaveBeenLastCalledWith({ silent: true })

    harness.emitWindow('online')
    await harness.flushMicrotasks()
    expect(mocks.checkForAppUpdate).toHaveBeenCalledTimes(2)
    expect(mocks.checkForAppUpdate).toHaveBeenLastCalledWith({ silent: true })

    await harness.runIntervals(UPDATE_CHECK_INTERVAL_MS)
    expect(mocks.checkForAppUpdate).toHaveBeenCalledTimes(3)
    expect(mocks.checkForAppUpdate).toHaveBeenLastCalledWith({ silent: true })

    harness.cleanup()
    harness.emitWindow('online')
    await harness.flushMicrotasks()
    expect(mocks.checkForAppUpdate).toHaveBeenCalledTimes(3)
  })

  it('V19-05 (F-08): renders Keluar button on Profile and calls signOut on click', async () => {
    writeAccountCache({ authId: 'u1', profile: profileU1, device: 'dev-1' })
    const harness = createHarness('#/profil')
    harness.settle()

    const profileEl = findElement(harness.getTree(), el => el.type === ProfilePage)
    expect(profileEl).not.toBeNull()
    expect(typeof profileEl?.props?.signOut).toBe('function')

    const signOutSpy = vi.fn(async () => {})
    const renderedProfile = ProfilePage({ employee: profileU1, signOut: signOutSpy })
    const logoutBtn = findElement(renderedProfile, el => typeof el.props?.onClick === 'function' && collectText(el).includes('Keluar'))
    expect(logoutBtn).not.toBeNull()

    ;(logoutBtn!.props!.onClick as () => void)()
    await harness.flushMicrotasks()
    expect(signOutSpy).toHaveBeenCalledTimes(1)

    await (profileEl!.props!.signOut as () => Promise<void>)()
    expect(mocks.rpc).toHaveBeenCalledWith('fn_revoke_device', { p_device: 'dev-1' })
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
    harness.cleanup()
  })
})
