const LATEST_GITHUB_MANIFEST_URL = 'https://github.com/Finarfin12/Absenta/releases/latest/download/latest.json'
const semverPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const maxNotesLength = 280
const maxTitleLength = 120

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-absenta-release-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

type Environment = (name: string) => string | undefined

export type NormalizedReleasePayload = {
  ok: true
  version: string
  title: string
  body: string
} | {
  ok: false
  error: string
  message: string
}

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: corsHeaders })
}

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder()
  const aBytes = encoder.encode(a)
  const bBytes = encoder.encode(b)
  const maxLen = Math.max(aBytes.length, bBytes.length)
  let diff = aBytes.length ^ bBytes.length
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0)
  }
  return diff === 0
}

export function stripMarkdownToPlainText(raw: string, maxLength = maxNotesLength): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, match => match.replace(/```[^\n]*\n?|```/g, ' '))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

  if (cleaned.length <= maxLength) return cleaned
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
}

export function normalizeReleasePayload(payload: unknown): NormalizedReleasePayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      error: 'invalid_payload',
      message: 'Format manifest rilis tidak valid.',
    }
  }

  const input = payload as Record<string, unknown>
  const rawVersion = typeof input.version === 'string' ? input.version.trim() : ''
  const version = rawVersion.replace(/^[vV]/, '')

  if (!version || !semverPattern.test(version)) {
    return {
      ok: false,
      error: 'invalid_version',
      message: 'Versi harus berformat semver yang valid (contoh: 0.1.12).',
    }
  }

  const defaultTitle = `Pembaruan Absenta v${version} tersedia`
  const rawTitle = typeof input.title === 'string' ? stripMarkdownToPlainText(input.title, maxTitleLength) : ''
  const title = rawTitle || defaultTitle

  const fallbackBody = `Pembaruan Absenta v${version} siap diunduh di menu Pengaturan.`
  const rawNotes = typeof input.notes === 'string' ? stripMarkdownToPlainText(input.notes, maxNotesLength) : ''
  const body = rawNotes || fallbackBody

  return { ok: true, version, title, body }
}

export function createNotifyAppUpdateHandler(env: Environment, fetcher: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }
    if (request.method !== 'POST') {
      return reply({ error: 'method_not_allowed', message: 'Metode tidak diizinkan.' }, 405)
    }

    const expectedSecret = env('ABSENTA_RELEASE_WEBHOOK_SECRET')
    if (expectedSecret) {
      const providedSecret = request.headers.get('x-absenta-release-secret') ?? ''
      if (!providedSecret || !constantTimeEqual(providedSecret, expectedSecret)) {
        return reply({ error: 'unauthorized', message: 'Secret rilis tidak valid.' }, 401)
      }
    }

    const manifestUrl = env('ABSENTA_RELEASE_MANIFEST_URL') || LATEST_GITHUB_MANIFEST_URL
    let manifestPayload: unknown
    try {
      const upstream = await fetcher(manifestUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Absenta-Release-Notifier',
        },
        signal: AbortSignal.timeout(10_000),
      })
      if (!upstream.ok) {
        return reply({ error: 'manifest_unavailable', message: 'Manifest rilis GitHub tidak tersedia.' }, 502)
      }
      manifestPayload = await upstream.json()
    } catch {
      return reply({ error: 'manifest_unavailable', message: 'Gagal menghubungi GitHub Releases.' }, 502)
    }

    const normalized = normalizeReleasePayload(manifestPayload)
    if (!normalized.ok) {
      return reply({ error: normalized.error, message: normalized.message }, 502)
    }

    const supabaseUrl = env('SUPABASE_URL')
    const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) {
      return reply({ error: 'server_misconfigured', message: 'Konfigurasi server belum lengkap.' }, 500)
    }

    try {
      const rpcResponse = await fetcher(`${supabaseUrl}/rest/v1/rpc/fn_announce_app_update`, {
        method: 'POST',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_version: normalized.version,
          p_title: normalized.title,
          p_body: normalized.body,
        }),
        signal: AbortSignal.timeout(10_000),
      })

      if (!rpcResponse.ok) {
        return reply({ error: 'announce_failed', message: 'Pengumuman rilis gagal diproses.' }, 502)
      }

      const data = await rpcResponse.json()
      return reply(data as object, 200)
    } catch {
      return reply({ error: 'announce_failed', message: 'Pengumuman rilis gagal diproses.' }, 502)
    }
  }
}

if (import.meta.main) {
  Deno.serve(createNotifyAppUpdateHandler(name => Deno.env.get(name)))
}
