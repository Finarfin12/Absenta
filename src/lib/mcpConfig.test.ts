import { describe, expect, it } from 'vitest'
import {
  buildLocalStdioMcpConfig,
  buildRemoteHttpMcpConfig,
  getMcpEndpointUrl,
  LOCAL_MCP_ENTRY_PATH,
  MCP_PUBLISHABLE_KEY_PLACEHOLDER,
  MCP_TOKEN_PLACEHOLDER,
} from './mcpConfig'

describe('mcpConfig', () => {
  it('forms the Remote MCP endpoint URL cleanly', () => {
    expect(getMcpEndpointUrl('https://contoh.supabase.co')).toBe('https://contoh.supabase.co/functions/v1/absenta-mcp')
    expect(getMcpEndpointUrl('  https://contoh.supabase.co///  ')).toBe('https://contoh.supabase.co/functions/v1/absenta-mcp')
    expect(getMcpEndpointUrl('')).toBe('')
    expect(getMcpEndpointUrl(undefined)).toBe('')
  })

  it('builds valid Remote HTTP JSON config with placeholder bearer token', () => {
    const endpoint = 'https://contoh.supabase.co/functions/v1/absenta-mcp'
    const raw = buildRemoteHttpMcpConfig(endpoint)
    const parsed = JSON.parse(raw)

    expect(parsed).toEqual({
      mcpServers: {
        absenta: {
          url: endpoint,
          headers: {
            Authorization: `Bearer ${MCP_TOKEN_PLACEHOLDER}`,
          },
        },
      },
    })
    expect(raw).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)
  })

  it('builds valid local stdio JSON config with placeholder credentials', () => {
    const raw = buildLocalStdioMcpConfig('https://contoh.supabase.co/')
    const parsed = JSON.parse(raw)

    expect(parsed).toEqual({
      mcpServers: {
        absenta: {
          command: 'node',
          args: [LOCAL_MCP_ENTRY_PATH],
          env: {
            ABSENTA_SUPABASE_URL: 'https://contoh.supabase.co',
            ABSENTA_SUPABASE_PUBLISHABLE_KEY: MCP_PUBLISHABLE_KEY_PLACEHOLDER,
            ABSENTA_ACCESS_TOKEN: MCP_TOKEN_PLACEHOLDER,
          },
        },
      },
    })
    expect(raw).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/)
  })
})
