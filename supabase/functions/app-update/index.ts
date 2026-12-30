const LATEST_GITHUB_MANIFEST_URL = 'https://github.com/Finarfin12/Absenta/releases/latest/download/latest.json'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }

  try {
    const upstream = await fetch(LATEST_GITHUB_MANIFEST_URL, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Absenta-App-Update-Proxy',
      },
      signal: AbortSignal.timeout(8000),
    })

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: 'Release manifest unavailable' }), {
        status: upstream.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      })
    }

    const body = await upstream.text()
    return new Response(body, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  } catch {
    return new Response(JSON.stringify({ error: 'Failed to reach GitHub Releases' }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    })
  }
})
