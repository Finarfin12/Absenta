import type { EmployeeRole } from './leave'
import type { Profile } from './account'

export const ACCOUNT_CACHE_KEY = 'absenta.account-cache.v1'
export const ACCOUNT_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const FUTURE_SKEW_TOLERANCE_MS = 60_000
const VALID_ROLES = new Set<EmployeeRole>(['staff', 'am', 'pm', 'hr', 'gm'])

export type CachedAccount = {
  authId: string
  profile: Profile
  device: string
  cachedAt: number
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidPreferences(value: unknown): boolean {
  if (!isRecord(value)) return false
  return typeof value.inapp === 'boolean'
    && typeof value.windows === 'boolean'
    && typeof value.android === 'boolean'
}

function isValidProfile(value: unknown): value is Profile {
  if (!isRecord(value)) return false
  return isNonEmptyString(value.id)
    && isNonEmptyString(value.full_name)
    && isNonEmptyString(value.employee_code)
    && typeof value.role === 'string'
    && VALID_ROLES.has(value.role as EmployeeRole)
    && typeof value.isSuperAdmin === 'boolean'
    && isValidPreferences(value.notification_preferences)
}

function isValidCachedAccount(value: unknown): value is CachedAccount {
  if (!isRecord(value)) return false
  return isNonEmptyString(value.authId)
    && isNonEmptyString(value.device)
    && typeof value.cachedAt === 'number'
    && Number.isFinite(value.cachedAt)
    && isValidProfile(value.profile)
}

export function clearAccountCache(): void {
  try {
    localStorage.removeItem(ACCOUNT_CACHE_KEY)
  } catch {
    // Ignore storage access errors in restricted/private environments.
  }
}

export function readAccountCache(now = Date.now()): CachedAccount | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_CACHE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isValidCachedAccount(parsed)) {
      clearAccountCache()
      return null
    }
    if (now - parsed.cachedAt > ACCOUNT_CACHE_TTL_MS || parsed.cachedAt > now + FUTURE_SKEW_TOLERANCE_MS) {
      clearAccountCache()
      return null
    }
    return parsed
  } catch {
    clearAccountCache()
    return null
  }
}

export function writeAccountCache(entry: Omit<CachedAccount, 'cachedAt'>, now = Date.now()): void {
  try {
    const payload: CachedAccount = {
      authId: entry.authId,
      profile: entry.profile,
      device: entry.device,
      cachedAt: now,
    }
    localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore quota or storage errors in restricted/private environments.
  }
}
