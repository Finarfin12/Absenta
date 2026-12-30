import { supabase } from './account'
import { MAX_SYNC_YEAR, MIN_SYNC_YEAR, type HolidaySyncResult } from './holidaySyncParser'

export const SYNC_YEAR_OPTIONS = [2026, 2027, 2028, 2029, 2030]

export function defaultSyncYear(now = new Date()): number {
  const year = now.getFullYear()
  if (year < MIN_SYNC_YEAR) return MIN_SYNC_YEAR
  if (year > MAX_SYNC_YEAR) return MAX_SYNC_YEAR
  return SYNC_YEAR_OPTIONS.includes(year) ? year : SYNC_YEAR_OPTIONS[0]
}

export function formatSyncSummary(result: Pick<HolidaySyncResult, 'inserted' | 'updated' | 'unchanged'>): string {
  return `${result.inserted} ditambah, ${result.updated} diperbarui, ${result.unchanged} tidak berubah`
}

export async function syncNationalHolidays(year: number, dryRun = false): Promise<HolidaySyncResult> {
  if (!supabase) throw new Error('Koneksi Supabase belum tersedia.')
  const { data, error } = await supabase.functions.invoke<HolidaySyncResult>('sync-holidays', {
    body: { year, dry_run: dryRun },
  })
  if (error) {
    let message = 'Sinkronisasi libur nasional belum berhasil.'
    const context = (error as { context?: Response }).context
    if (context && typeof context.json === 'function') {
      try {
        const body = await context.json() as { message?: string }
        if (body?.message) message = body.message
      } catch {
        // Keep generic message
      }
    } else if (error.message) {
      message = error.message
    }
    throw new Error(message)
  }
  if (!data) throw new Error('Respons sinkronisasi tidak tersedia.')
  return data
}
