import { createClient } from '@supabase/supabase-js'
import type { EmployeeRole } from './leave'

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const url = supabaseUrl
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
export const supabase = url && key ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
}) : null

export function recoveryClient() {
  if (!url || !key) throw new Error('Layanan akun belum tersedia.')
  return createClient(url, key, {
    auth: { storageKey: 'absenta-recovery', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

export const roleLabel: Record<EmployeeRole, string> = { staff: 'Staf', am: 'AM', pm: 'PM', hr: 'HR', gm: 'GM' }
export type Preferences = { inapp: boolean; windows: boolean; android: boolean }
export type Profile = {
  id: string
  full_name: string
  employee_code: string
  role: EmployeeRole
  isSuperAdmin: boolean
  notification_preferences: Preferences
  job_titles: { name: string; requires_am_approval: boolean } | null
  business_units: { name: string } | null
}

export function canManageAdministration(profile: Profile) {
  return profile.role === 'hr' || profile.isSuperAdmin
}
export type Balance = { quota: number; used: number; pending: number; available: number }

const errors: Record<string, string> = {
  credentials_invalid: 'ID karyawan atau kata sandi tidak cocok.',
  identity_invalid: 'Nama lengkap dan ID karyawan tidak cocok.',
  inactive: 'Akun Anda nonaktif. Hubungi HR untuk bantuan.',
  code_invalid: 'Kode salah, kedaluwarsa, atau telah digunakan. Coba lagi atau minta kode baru.',
  delivery_unavailable: 'Kode belum bisa dikirim. Coba lagi nanti atau hubungi HR.',
  rate_limited: 'Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.',
  invalid_input: 'Periksa kembali isian Anda.',
}

export async function publicAction<T>(action: string, values: Record<string, string>) {
  if (!url || !key) throw new Error('Layanan akun belum tersedia.')
  const response = await fetch(url + '/functions/v1/public-balance-check', {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...values }),
    signal: AbortSignal.timeout(18_000),
  }).catch(() => { throw new Error('Layanan belum bisa dijangkau. Coba lagi.') })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new Error(errors[result?.error] ?? 'Layanan belum tersedia. Coba lagi.')
  return result as T
}

export async function loadProfile(authId: string) {
  if (!supabase) throw new Error('Layanan akun belum tersedia.')
  const [profile, admin] = await Promise.all([
    supabase.from('employees')
      .select('id,full_name,employee_code,role,notification_preferences,job_titles!employees_job_title_id_fkey(name,requires_am_approval),business_units!employees_business_unit_id_fkey(name)')
      .eq('auth_user_id', authId).maybeSingle().overrideTypes<Omit<Profile, 'isSuperAdmin'>, { merge: false }>(),
    supabase.rpc('fn_my_super_admin'),
  ])
  if (profile.error || admin.error) throw new Error('Profil belum bisa dimuat. Coba lagi.')
  return profile.data ? { ...profile.data, isSuperAdmin: admin.data === true } : null
}

export async function registerDevice() {
  if (!supabase) throw new Error('Layanan akun belum tersedia.')
  const android = /android/i.test(navigator.userAgent)
  const { data, error } = await supabase.rpc('fn_register_device', { p_platform: android ? 'android' : 'windows', p_name: android ? 'Android' : 'Desktop' })
  if (error || typeof data !== 'string') throw new Error('Perangkat belum bisa didaftarkan. Coba masuk lagi.')
  return data
}
