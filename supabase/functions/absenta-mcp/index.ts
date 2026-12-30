import { createHttpHandler } from '../_shared/absenta-mcp/http.ts'

const url = Deno.env.get('SUPABASE_URL')
const publishableKey = Deno.env.get('SUPABASE_ANON_KEY')
if (!url || !publishableKey) throw new Error('Konfigurasi Supabase belum lengkap.')

const resource = Deno.env.get('ABSENTA_MCP_RESOURCE_URL')
const issuer = Deno.env.get('ABSENTA_MCP_OAUTH_ISSUER')
if (Boolean(resource) !== Boolean(issuer)) throw new Error('Resource dan issuer OAuth harus dipasang bersama.')

Deno.serve(createHttpHandler({
  url,
  publishableKey,
  oauth: resource && issuer ? { resource, issuer } : undefined,
}))
