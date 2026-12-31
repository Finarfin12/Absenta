import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile } from './account'
import {
  ACCOUNT_CACHE_KEY,
  ACCOUNT_CACHE_TTL_MS,
  clearAccountCache,
  readAccountCache,
  writeAccountCache,
} from './sessionCache'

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

const sampleProfile: Profile = {
  id: 'emp-1',
  full_name: 'Budi Santoso',
  employee_code: 'EMP-001',
  role: 'staff',
  isSuperAdmin: false,
  notification_preferences: { inapp: true, windows: true, android: true },
  job_titles: { name: 'Staf Operasional', requires_am_approval: true },
  business_units: { name: 'Operasional' },
}

describe('sessionCache (SC-01)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
  })

  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('writes and reads a valid cached account entry', () => {
    const now = 1_700_000_000_000
    writeAccountCache({ authId: 'u1', profile: sampleProfile, device: 'dev-1' }, now)
    expect(readAccountCache(now + 1000)).toEqual({
      authId: 'u1',
      profile: sampleProfile,
      device: 'dev-1',
      cachedAt: now,
    })
  })

  it('returns null and clears storage when cache exceeds 30-day TTL', () => {
    const now = 1_700_000_000_000
    writeAccountCache({ authId: 'u1', profile: sampleProfile, device: 'dev-1' }, now)
    expect(readAccountCache(now + ACCOUNT_CACHE_TTL_MS)).not.toBeNull()
    expect(readAccountCache(now + ACCOUNT_CACHE_TTL_MS + 1)).toBeNull()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
  })

  it('returns null and clears storage when cachedAt is far in the future', () => {
    const now = 1_700_000_000_000
    writeAccountCache({ authId: 'u1', profile: sampleProfile, device: 'dev-1' }, now + 120_000)
    expect(readAccountCache(now)).toBeNull()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
  })

  it('returns null and clears storage on corrupt JSON or incomplete structure', () => {
    localStorage.setItem(ACCOUNT_CACHE_KEY, '{not-json')
    expect(readAccountCache()).toBeNull()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()

    localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify({
      authId: 'u1',
      device: 'dev-1',
      cachedAt: Date.now(),
      profile: { id: 'emp-1', full_name: '', employee_code: 'EMP-001', role: 'staff' },
    }))
    expect(readAccountCache()).toBeNull()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()

    localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify({
      authId: 'u1',
      device: 'dev-1',
      cachedAt: Date.now(),
      profile: { ...sampleProfile, role: 'unknown' },
    }))
    expect(readAccountCache()).toBeNull()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()
  })

  it('clears cache safely and ignores storage exceptions', () => {
    writeAccountCache({ authId: 'u1', profile: sampleProfile, device: 'dev-1' })
    clearAccountCache()
    expect(localStorage.getItem(ACCOUNT_CACHE_KEY)).toBeNull()

    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('quota') },
      removeItem: () => { throw new Error('blocked') },
      clear: () => {},
    })
    expect(() => writeAccountCache({ authId: 'u1', profile: sampleProfile, device: 'dev-1' })).not.toThrow()
    expect(readAccountCache()).toBeNull()
    expect(() => clearAccountCache()).not.toThrow()
  })
})
