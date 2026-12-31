import pkg from '../../package.json'

export const APP_VERSION = pkg.version
const DEFAULT_SUPABASE_URL = 'https://ergirrjijqalrgpdudct.supabase.co'

export function getLatestManifestUrl(supabaseUrl?: string): string {
  const raw = (supabaseUrl ?? (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? DEFAULT_SUPABASE_URL).trim()
  const base = (raw || DEFAULT_SUPABASE_URL).replace(/\/+$/, '')
  return `${base}/functions/v1/app-update`
}

export const LATEST_MANIFEST_URL = getLatestManifestUrl()

const TRUSTED_RELEASE_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
])

export type UpdateManifest = {
  version?: string
  notes?: string
  pub_date?: string
  android_apk_url?: string
  platforms?: Record<string, { url?: string; signature?: string }>
}

export type UpdateInfo = {
  version: string
  notes: string
  mode: 'desktop' | 'android'
  downloadUrl?: string
  install?: (onProgress?: (percent: number | null) => void) => Promise<void>
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function isAndroidRuntime(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)
}

export async function setDesktopAllowClose(allow: boolean): Promise<void> {
  if (!isTauriRuntime() || isAndroidRuntime()) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('set_allow_close', { allow })
}

export function compareSemver(a: string, b: string): number {
  const parse = (value: string) =>
    value.trim().replace(/^v/i, '').split('-')[0].split('.').map(part => Number.parseInt(part, 10) || 0)
  const left = parse(a)
  const right = parse(b)
  for (let i = 0; i < Math.max(left.length, right.length, 3); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

export function isTrustedReleaseUrl(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false
  try {
    const parsed = new URL(rawUrl)
    return parsed.protocol === 'https:' && TRUSTED_RELEASE_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

export async function openUpdateDownloadUrl(url: string): Promise<void> {
  if (!isTrustedReleaseUrl(url)) {
    throw new Error('Tautan pembaruan tidak tepercaya.')
  }
  if (isTauriRuntime()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function parseAndroidUpdateManifest(manifest: UpdateManifest, currentVersion = APP_VERSION): UpdateInfo | null {
  const version = manifest.version?.trim()
  if (!version || compareSemver(version, currentVersion) <= 0) return null
  const apkUrl = manifest.android_apk_url?.trim() || manifest.platforms?.['android-aarch64']?.url?.trim()
  if (!isTrustedReleaseUrl(apkUrl)) return null
  return {
    version,
    notes: manifest.notes?.trim() ?? '',
    mode: 'android',
    downloadUrl: apkUrl,
  }
}

export async function checkForAppUpdate(options?: { silent?: boolean; manifestUrl?: string }): Promise<UpdateInfo | null> {
  const silent = options?.silent ?? false

  if (isTauriRuntime() && !isAndroidRuntime()) {
    try {
      const { check } = await import('@tauri-apps/plugin-updater')
      const { relaunch } = await import('@tauri-apps/plugin-process')
      const update = await check()
      if (!update) return null
      return {
        version: update.version,
        notes: update.body ?? '',
        mode: 'desktop',
        install: async (onProgress) => {
          let total = 0
          let downloaded = 0
          await setDesktopAllowClose(true)
          try {
            await update.downloadAndInstall(event => {
              if (event.event === 'Started') {
                total = event.data.contentLength ?? 0
                onProgress?.(total > 0 ? 0 : null)
              } else if (event.event === 'Progress') {
                downloaded += event.data.chunkLength
                onProgress?.(total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : null)
              } else if (event.event === 'Finished') {
                onProgress?.(100)
              }
            })
            await relaunch()
          } catch (error) {
            await setDesktopAllowClose(false).catch(() => {})
            throw error
          }
        },
      }
    } catch (error) {
      if (silent) return null
      throw new Error(error instanceof Error ? error.message : 'Pembaruan belum bisa diperiksa.')
    }
  }

  try {
    const response = await fetch(options?.manifestUrl ?? LATEST_MANIFEST_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      if (silent) return null
      throw new Error('Pembaruan belum tersedia saat ini.')
    }
    const manifest = await response.json() as UpdateManifest
    return parseAndroidUpdateManifest(manifest, APP_VERSION)
  } catch (error) {
    if (silent) return null
    throw new Error(error instanceof Error ? error.message : 'Pembaruan belum bisa diperiksa.')
  }
}
