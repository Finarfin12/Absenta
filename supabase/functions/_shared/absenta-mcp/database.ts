export class AuthenticationError extends Error {}

export class DatabaseError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

export type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>

export type SupabaseConnection = {
  url: string
  publishableKey: string
}

export async function connectAsUser(config: SupabaseConnection, token: string): Promise<Rpc> {
  const url = new URL(config.url)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]', 'kong'].includes(url.hostname))) {
    throw new Error('URL Supabase harus memakai HTTPS.')
  }

  // Claims here can reject a malformed or privileged token. Supabase Auth
  // verifies the signature and validates the user before any RPC is available.
  let claims: { role?: string; sub?: string; is_anonymous?: boolean }
  try {
    const segments = token.split('.')
    if (segments.length !== 3 || !segments.every(segment => /^[\w-]+$/.test(segment))) {
      throw new Error()
    }
    claims = JSON.parse(atob(segments[1].replaceAll('-', '+').replaceAll('_', '/')))
    if (claims.role !== 'authenticated' || !claims.sub || claims.is_anonymous) throw new Error()
  } catch {
    throw new AuthenticationError('JWT sesi pengguna Absenta diperlukan.')
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    apikey: config.publishableKey,
    'Content-Type': 'application/json',
  }
  const authResponse = await fetch(new URL('/auth/v1/user', url), {
    headers, redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  if ([400, 401, 403, 422].includes(authResponse.status)) {
    throw new AuthenticationError('JWT sesi pengguna tidak valid atau kedaluwarsa.')
  }
  if (!authResponse.ok) throw new Error('Supabase Auth tidak tersedia.')
  const user = await authResponse.json()
  if (user.id !== claims.sub || user.is_anonymous) {
    throw new AuthenticationError('JWT sesi pengguna tidak valid.')
  }

  return async (name, args) => {
    const response = await fetch(new URL(`/rest/v1/rpc/${name}`, url), {
      method: 'POST', headers, body: JSON.stringify(args),
      redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    if (response.status === 401) {
      throw new AuthenticationError('JWT sesi pengguna tidak valid atau kedaluwarsa.')
    }
    const payload = await response.json()
    if (!response.ok) throw new DatabaseError(payload.code, payload.message)
    return payload
  }
}
