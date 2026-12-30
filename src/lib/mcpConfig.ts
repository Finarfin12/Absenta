export const MCP_TOKEN_PLACEHOLDER = '<TOKEN_SESI_ANDA>'
export const MCP_PUBLISHABLE_KEY_PLACEHOLDER = '<PUBLISHABLE_KEY_SUPABASE>'
export const LOCAL_MCP_ENTRY_PATH = 'C:/Absenta/mcp-server/dist/mcp-server/src/index.js'

function normalizeBaseUrl(supabaseUrl: string | undefined): string {
  return (supabaseUrl ?? '').trim().replace(/\/+$/, '')
}

export function getMcpEndpointUrl(supabaseUrl: string | undefined): string {
  const base = normalizeBaseUrl(supabaseUrl)
  return base ? `${base}/functions/v1/absenta-mcp` : ''
}

export function buildRemoteHttpMcpConfig(endpointUrl: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        absenta: {
          url: endpointUrl.trim(),
          headers: {
            Authorization: `Bearer ${MCP_TOKEN_PLACEHOLDER}`,
          },
        },
      },
    },
    null,
    2,
  )
}

export function buildLocalStdioMcpConfig(supabaseUrl: string): string {
  const base = normalizeBaseUrl(supabaseUrl)
  return JSON.stringify(
    {
      mcpServers: {
        absenta: {
          command: 'node',
          args: [LOCAL_MCP_ENTRY_PATH],
          env: {
            ABSENTA_SUPABASE_URL: base,
            ABSENTA_SUPABASE_PUBLISHABLE_KEY: MCP_PUBLISHABLE_KEY_PLACEHOLDER,
            ABSENTA_ACCESS_TOKEN: MCP_TOKEN_PLACEHOLDER,
          },
        },
      },
    },
    null,
    2,
  )
}
