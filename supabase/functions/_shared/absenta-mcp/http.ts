import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { AuthenticationError, connectAsUser, type SupabaseConnection } from './database.ts'
import { createAbsentaServer } from './server.ts'

type HttpConfig = SupabaseConnection & {
  oauth?: { resource: string; issuer: string }
}

export function createHttpHandler(config: HttpConfig) {
  const metadata = config.oauth && new URL(config.oauth.resource.replace(/\/$/, '') + '/.well-known/oauth-protected-resource')
  return async (request: Request): Promise<Response> => {
    const { pathname, origin } = new URL(request.url)
    const sourceOrigin = request.headers.get('Origin')
    if (sourceOrigin && sourceOrigin !== origin && sourceOrigin !== metadata?.origin) {
      return Response.json({ error: 'Origin tidak diizinkan.' }, { status: 403 })
    }
    const metadataPath = metadata?.pathname
    const edgeMetadataPath = metadataPath?.replace(/^\/functions\/v1(?=\/)/, '')
    if (config.oauth && request.method === 'GET' &&
      (pathname === metadataPath || pathname === edgeMetadataPath)) {
      return Response.json({
        resource: config.oauth.resource,
        authorization_servers: [config.oauth.issuer],
        bearer_methods_supported: ['header'],
        resource_name: 'Absenta',
      })
    }

    const authorization = request.headers.get('Authorization')
    const token = /^Bearer ([^\s,]+)$/i.exec(authorization ?? '')?.[1]
    try {
      if (!token) throw new AuthenticationError('Kirim Authorization: Bearer dengan JWT sesi pengguna Absenta.')
      const rpc = await connectAsUser(config, token)
      const server = createAbsentaServer(rpc)
      const transport = new WebStandardStreamableHTTPServerTransport({
        enableJsonResponse: true,
        maxRequestBodySize: 32768,
      })
      await server.connect(transport)
      try {
        const result = await transport.handleRequest(request)
        const headers = new Headers(result.headers)
        headers.set('Cache-Control', 'no-store')
        return new Response(result.body, { status: result.status, headers })
      } finally {
        await server.close()
      }
    } catch (error) {
      if (!(error instanceof AuthenticationError)) {
        return Response.json({ error: 'MCP Absenta sementara tidak tersedia.' }, { status: 503 })
      }
      const challenge = ['realm="absenta"']
      if (authorization) challenge.push('error="invalid_token"')
      if (metadata) challenge.push(`resource_metadata="${metadata.href}"`)
      return Response.json({ error: error.message }, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer ' + challenge.join(', '), 'Cache-Control': 'no-store' },
      })
    }
  }
}
