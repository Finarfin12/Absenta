import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { AuthenticationError, connectAsUser } from '../../supabase/functions/_shared/absenta-mcp/database.ts'
import { createAbsentaServer } from '../../supabase/functions/_shared/absenta-mcp/server.ts'

async function main() {
  const { ABSENTA_SUPABASE_URL: url, ABSENTA_SUPABASE_PUBLISHABLE_KEY: publishableKey,
    ABSENTA_ACCESS_TOKEN: token } = process.env
  if (!url || !publishableKey || !token) {
    console.error('Isi ABSENTA_SUPABASE_URL, ABSENTA_SUPABASE_PUBLISHABLE_KEY, dan ABSENTA_ACCESS_TOKEN.')
    process.exitCode = 1
    return
  }
  const rpc = await connectAsUser({ url, publishableKey }, token)
  await createAbsentaServer(rpc).connect(new StdioServerTransport())
}

main().catch(error => {
  console.error(error instanceof AuthenticationError ? error.message : 'MCP Absenta tidak dapat dimulai.')
  process.exitCode = 1
})
