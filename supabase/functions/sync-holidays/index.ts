import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import {
  fetchHolidaysWithFallback,
  planHolidaySync,
  validateSyncYear,
  type ExistingHoliday,
  type HolidaySyncResult,
} from '../_shared/holiday-sync/parser.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() || null
}

type CallerProfile = {
  id: string
  role: string
  is_super_admin: boolean
  is_active: boolean
}

export type SyncHolidaysDeps = {
  getUser: (token: string) => Promise<{ id: string } | null>
  getEmployee: (authUserId: string) => Promise<CallerProfile | null>
  listHolidaysForYear: (year: number) => Promise<ExistingHoliday[]>
  upsertHolidays: (
    rows: Array<{
      holiday_date: string
      name: string
      is_joint_leave: boolean
      is_observance: boolean
      created_by: string
    }>,
  ) => Promise<void>
  fetcher?: typeof fetch
}

export function createSyncHolidaysHandler(deps: SyncHolidaysDeps) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }
    if (request.method !== 'POST') {
      return reply({ error: 'method_not_allowed', message: 'Metode tidak diizinkan.' }, 405)
    }

    const token = extractBearerToken(request)
    if (!token) {
      return reply({ error: 'unauthorized', message: 'Sesi masuk tidak ditemukan.' }, 401)
    }

    const user = await deps.getUser(token)
    if (!user) {
      return reply({ error: 'unauthorized', message: 'Sesi masuk tidak valid.' }, 401)
    }

    const employee = await deps.getEmployee(user.id)
    if (!employee || !employee.is_active || (employee.role !== 'hr' && !employee.is_super_admin)) {
      return reply(
        { error: 'forbidden', message: 'Hanya HR atau Admin Aplikasi Utama yang dapat menyinkronkan libur.' },
        403,
      )
    }

    let body: unknown
    try {
      const raw = await request.text()
      if (!raw || raw.length > 2048) {
        return reply({ error: 'invalid_input', message: 'Permintaan tidak valid.' }, 400)
      }
      body = JSON.parse(raw)
    } catch {
      return reply({ error: 'invalid_input', message: 'Format JSON tidak valid.' }, 400)
    }

    const payload = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
    const year = validateSyncYear(payload.year)
    if (year === null) {
      return reply({ error: 'invalid_year', message: 'Tahun harus berupa bilangan bulat antara 2024 dan 2035.' }, 400)
    }
    const dryRun = payload.dry_run === true

    try {
      const { source, items } = await fetchHolidaysWithFallback(year, deps.fetcher ?? fetch)
      const existing = await deps.listHolidaysForYear(year)
      const plan = planHolidaySync(items, existing)

      if (!dryRun && (plan.toInsert.length > 0 || plan.toUpdate.length > 0)) {
        const rows = [...plan.toInsert, ...plan.toUpdate].map(item => ({
          holiday_date: item.holiday_date,
          name: item.name,
          is_joint_leave: item.is_joint_leave,
          is_observance: item.is_joint_leave ? false : item.is_observance,
          created_by: employee.id,
        }))
        await deps.upsertHolidays(rows)
      }

      const result: HolidaySyncResult = {
        year,
        source,
        total_fetched: items.length,
        inserted: plan.toInsert.length,
        updated: plan.toUpdate.length,
        unchanged: plan.unchanged,
        items,
      }
      return reply(result, 200)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menyinkronkan libur nasional.'
      return reply({ error: 'sync_failed', message }, 502)
    }
  }
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anonKey || !serviceKey) {
    throw new Error('Konfigurasi Supabase belum lengkap.')
  }

  const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } }
  const admin = createClient(url, serviceKey, clientOptions)

  Deno.serve(
    createSyncHolidaysHandler({
      async getUser(token) {
        const userClient = createClient(url, anonKey, clientOptions)
        const { data, error } = await userClient.auth.getUser(token)
        if (error || !data.user) return null
        return { id: data.user.id }
      },
      async getEmployee(authUserId) {
        const { data, error } = await admin
          .from('employees')
          .select('id, role, is_super_admin, is_active')
          .eq('auth_user_id', authUserId)
          .maybeSingle()
        if (error || !data) return null
        return data as CallerProfile
      },
      async listHolidaysForYear(year) {
        const { data, error } = await admin
          .from('holidays')
          .select('id, holiday_date, name, is_joint_leave, is_observance')
          .gte('holiday_date', `${year}-01-01`)
          .lte('holiday_date', `${year}-12-31`)
        if (error) throw new Error('Gagal membaca daftar libur saat ini.')
        return (data ?? []) as ExistingHoliday[]
      },
      async upsertHolidays(rows) {
        const { error } = await admin
          .from('holidays')
          .upsert(rows, { onConflict: 'holiday_date' })
        if (error) throw new Error('Gagal menyimpan pembaruan libur nasional.')
      },
    }),
  )
}
