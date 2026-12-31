import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createHttpHandler } from '../mcp-server/dist/supabase/functions/_shared/absenta-mcp/http.js'

const functions = {
  fn_mcp_calendar: ['p_start', 'p_end', 'p_unit'],
  fn_mcp_employee_balance: ['p_query'],
  fn_mcp_my_leaves: ['p_status', 'p_year', 'p_limit'],
  fn_mcp_pending_approvals: ['p_role', 'p_unit'],
  fn_mcp_monthly_summary: ['p_year', 'p_month', 'p_unit'],
  fn_mcp_preview_leave: ['p_start', 'p_end', 'p_duration'],
  fn_submit_leave: ['p_start', 'p_end', 'p_duration', 'p_reason'],
  fn_request_leave_cancellation: ['p_request', 'p_reason'],
  fn_decide_leave: ['p_approval', 'p_decision', 'p_note', 'p_override'],
}
const names = [
  'get_calendar', 'get_employee_balance', 'list_my_leaves', 'list_pending_approvals', 'get_monthly_summary',
  'preview_leave', 'submit_leave', 'cancel_leave', 'decide_approval',
].map(name => 'absenta_' + name).sort()

function fixtureJwt(user, role = 'authenticated') {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  return encode({ alg: 'HS256' }) + '.' + encode({ sub: user.auth, role }) + '.fixture'
}

export async function checkMcp({ conn, asAuth, scalar, people, date, decide, approval, pass }) {
  for (const signature of [
    'fn_mcp_calendar(date,date,text)', 'fn_mcp_employee_balance(text)', 'fn_mcp_my_leaves(text,integer,integer)',
    'fn_mcp_pending_approvals(text,text)', 'fn_mcp_monthly_summary(integer,integer,text)',
    'fn_mcp_preview_leave(date,date,text)',
  ]) {
    assert.equal(await scalar(conn, "select has_function_privilege('anon',$1,'execute') as value",
      ['public.' + signature]), false)
  }
  const tokens = new Map(Object.values(people).map(user => [fixtureJwt(user), user]))
  let rpcCount = 0
  let url
  let httpHandler
  const server = createServer(async (incoming, outgoing) => {
    const path = new URL(incoming.url, url).pathname
    const bearer = incoming.headers.authorization
    const user = tokens.get(bearer?.slice(7))
    const respond = (status, value) => {
      outgoing.writeHead(status, { 'Content-Type': 'application/json' })
      outgoing.end(JSON.stringify(value))
    }
    try {
      if (/^\/(?:functions\/v1\/)?absenta-mcp(?:\/|$)/.test(path)) {
        const response = await httpHandler(new Request(new URL(incoming.url, url), {
          method: incoming.method, headers: incoming.headers,
          ...(incoming.method === 'POST' && { body: Readable.toWeb(incoming), duplex: 'half' }),
        }))
        outgoing.writeHead(response.status, Object.fromEntries(response.headers))
        outgoing.end(Buffer.from(await response.arrayBuffer()))
        return
      }
      if (!user || incoming.headers.apikey !== 'TEST-ABS-PUBLISHABLE') {
        respond(401, { message: 'Invalid test token' })
        return
      }
      if (path === '/auth/v1/user') {
        respond(200, { id: user.auth })
        return
      }
      const name = path.split('/').at(-1)
      assert.ok(Object.hasOwn(functions, name))
      assert.equal(path, '/rest/v1/rpc/' + name)
      const chunks = []
      for await (const chunk of incoming) chunks.push(chunk)
      const args = JSON.parse(Buffer.concat(chunks).toString())
      assert.ok(Object.keys(args).every(key => functions[name].includes(key)))
      const keys = functions[name].filter(key => Object.hasOwn(args, key))
      const params = keys.map((key, i) => key + ' => $' + (i + 1))
      rpcCount += 1
      const value = await asAuth(conn, user, c => scalar(c,
        'select public.' + name + '(' + params.join(', ') + ') as value', keys.map(key => args[key])))
      respond(200, value)
    } catch (error) {
      respond(error.code === '42501' ? 403 : 400, { code: error.code, message: error.message })
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  url = new URL(`http://127.0.0.1:${server.address().port}`)
  const endpoint = new URL('/functions/v1/absenta-mcp', url)
  const oauth = { resource: endpoint.href, issuer: new URL('/auth/v1', url).href }
  httpHandler = createHttpHandler({ url: url.href, publishableKey: 'TEST-ABS-PUBLISHABLE', oauth })

  try {
    for (const malformed of [undefined, 'not-a-jwt', fixtureJwt(people.staff, 'service_role'), fixtureJwt({ auth: people.pm.auth + 'x' })]) {
      const response = await fetch(endpoint, { headers: malformed ? { Authorization: 'Bearer ' + malformed } : {} })
      assert.equal(response.status, 401)
      assert.match(response.headers.get('www-authenticate'), /^Bearer .*resource_metadata=/)
    }
    assert.deepEqual(await (await fetch(endpoint.href + '/.well-known/oauth-protected-resource')).json(), {
      resource: endpoint.href, authorization_servers: [oauth.issuer], bearer_methods_supported: ['header'],
      resource_name: 'Absenta',
    })
    const edgeMetadata = await fetch(new URL('/absenta-mcp/.well-known/oauth-protected-resource', url))
    assert.equal(edgeMetadata.status, 200)
    assert.equal((await edgeMetadata.json()).resource, endpoint.href)
    assert.equal((await fetch(endpoint, { headers: { Origin: 'https://example.test' } })).status, 403)
    assert.equal(rpcCount, 0)
    assert.equal(await scalar(conn, 'select is_super_admin as value from public.employees where id=$1', [people.admin.id]), true)

    for (const transportName of ['http', 'stdio']) {
      const clients = {}
      try {
        for (const name of ['staff', 'pm', 'pm2', 'hr', 'admin']) {
          const token = fixtureJwt(people[name])
          const transport = transportName === 'http'
            ? new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { Authorization: 'Bearer ' + token } } })
            : new StdioClientTransport({
              command: process.execPath,
              args: [fileURLToPath(new URL('../mcp-server/dist/mcp-server/src/index.js', import.meta.url))],
              env: { ABSENTA_SUPABASE_URL: url.href, ABSENTA_SUPABASE_PUBLISHABLE_KEY: 'TEST-ABS-PUBLISHABLE',
                ABSENTA_ACCESS_TOKEN: token },
            })
          const client = new Client({ name: 'TEST-ABS-T13', version: '1.0.0' })
          clients[name] = client
          await client.connect(transport)
          assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), names)
        }

        const call = async (who, tool, args, expectedError) => {
          const result = await clients[who].callTool({ name: 'absenta_' + tool, arguments: args })
          assert.equal(Boolean(result.isError), Boolean(expectedError), JSON.stringify(result.content))
          const payload = JSON.parse(result.content[0].text)
          if (expectedError) assert.match(payload.error, expectedError)
          return payload
        }
        const day = await scalar(conn, 'select ($1::date + $2::int)::text as value', [date, transportName === 'http' ? 28 : 35])
        const month = { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) }
        const dates = { start_date: day, end_date: day }
        const business_unit = 'TEST-Unit Absenta'
        const submission = { ...dates, duration_type: 'half_day_morning', reason: 'TEST-ABS-PRIVATE-REASON' }
        const count = () => scalar(conn, 'select count(*)::int as value from public.leave_requests')
        if (month.year !== Number(date.slice(0, 4))) {
          await asAuth(conn, people.hr, c => c.query("select public.fn_record_balance($1,$2,'hr_adjustment',2,'TEST-ABS-MCP-QUOTA')",
            [people.staff.id, month.year]))
        }
        const before = await count()

        const staffPreview = await call('staff', 'preview_leave', { ...dates, duration_type: 'half_day_morning' })
        assert.equal(staffPreview.working_days, 0.5)
        assert.equal(staffPreview.projected_balance[0].available_after, staffPreview.years[0].available - 0.5)
        assert.deepEqual(staffPreview.approvers.map(row => row.role), ['pm', 'hr', 'gm'])
        await call('staff', 'submit_leave', { ...submission, confirm: false }, /confirm: true/)
        assert.equal(await count(), before)
        const requestId = await call('staff', 'submit_leave', { ...submission, confirm: true })
        assert.equal(await scalar(conn, 'select employee_id as value from public.leave_requests where id=$1', [requestId]), people.staff.id)

        const join = (who, tool, args) => call(who, tool, { ...args, business_unit })
        for (const who of ['staff', 'hr', 'pm', 'admin']) {
          const calendar = await join(who, 'get_calendar', dates)
          assert.ok(calendar.leaves.some(row => row.name === 'TEST-ABS-STAFF' && row.start === day))
          assert.doesNotMatch(JSON.stringify(calendar), /reason|attachment_path|TEST-ABS-PRIVATE-REASON/)
          const balances = await call(who, 'get_employee_balance', {})
          if (who === 'staff' || who === 'pm') {
            assert.deepEqual(balances.map(row => row.employee_code), ['TEST-ABS-' + who.toUpperCase()])
          } else {
            assert.ok(balances.length > 1)
          }
          const queue = await join(who, 'list_pending_approvals', {})
          assert.equal(queue.some(row => row.request_id === requestId), who === 'hr' || who === 'pm')
          if (who === 'hr' || who === 'pm') {
            const entry = queue.find(row => row.request_id === requestId)
            assert.ok(typeof entry.approval_id === 'string' && entry.approval_id.length > 0)
            assert.equal(typeof entry.delegated, 'boolean')
          }
          assert.doesNotMatch(JSON.stringify(queue), /reason|attachment_path|TEST-ABS-PRIVATE-REASON/)
          if (who === 'staff') {
            await call(who, 'get_monthly_summary', { ...month, business_unit }, /Akses ditolak/)
          } else {
            const report = await join(who, 'get_monthly_summary', month)
            assert.ok(report.some(row => row.status === 'pending' && row.working_days >= 0.5))
          }
        }
        assert.deepEqual(await call('staff', 'get_employee_balance', { query: 'TEST-ABS-HR' }), [])
        assert.deepEqual(await join('pm2', 'list_pending_approvals', {}), [])
        assert.deepEqual(await join('pm2', 'get_monthly_summary', month), [])
        assert.deepEqual(await join('pm', 'list_pending_approvals', { role: 'hr' }), [])
        assert.deepEqual((await call('staff', 'get_calendar', { ...dates, business_unit: 'TEST-ABS-NO-SUCH-UNIT' })).leaves, [])
        const pmPreview = await call('pm', 'preview_leave', dates)
        assert.equal(pmPreview.working_days, 1)
        assert.ok(pmPreview.conflicts.includes('TEST-ABS-STAFF'))
        assert.equal(await count(), before + 1)

        const staffLeaves = await call('staff', 'list_my_leaves', { status: 'pending', year: month.year, limit: 10 })
        assert.ok(staffLeaves.some(row => row.request_id === requestId && Array.isArray(row.approvals) && row.approvals.length === 3))
        assert.equal((await call('pm', 'list_my_leaves', { year: month.year })).some(row => row.request_id === requestId), false)

        await call('pm', 'cancel_leave', { request_id: requestId, confirm: true }, /milik Anda tidak ditemukan/)
        await call('staff', 'cancel_leave', { request_id: requestId, confirm: false }, /confirm: true/)
        assert.equal(await scalar(conn, 'select status as value from public.leave_requests where id=$1', [requestId]), 'pending')
        assert.equal(await call('staff', 'cancel_leave', { request_id: requestId, confirm: true }), 'cancelled')

        const approvedId = await call('staff', 'submit_leave', { ...submission, confirm: true })
        const pmQueue = await join('pm', 'list_pending_approvals', {})
        const pmEntry = pmQueue.find(row => row.request_id === approvedId)
        assert.ok(pmEntry && typeof pmEntry.approval_id === 'string')
        await call('pm', 'decide_approval', { approval_id: pmEntry.approval_id, decision: 'approved', confirm: false }, /confirm: true/)
        await call('pm', 'decide_approval', { approval_id: pmEntry.approval_id, decision: 'rejected', confirm: true }, /alasan penolakan/i)
        assert.equal(await call('pm', 'decide_approval', { approval_id: pmEntry.approval_id, decision: 'approved', confirm: true }), 'pending')
        for (const role of ['hr', 'gm']) {
          await decide(conn, people[role], await approval(approvedId, role), 'approved')
        }
        assert.equal(await scalar(conn, 'select status as value from public.leave_requests where id=$1', [approvedId]), 'approved')
        await call('staff', 'cancel_leave', { request_id: approvedId, confirm: true }, /alasan pembatalan/)
        const cancel = { request_id: approvedId, reason: 'TEST-ABS-CANCEL' }
        await call('staff', 'cancel_leave', { ...cancel, confirm: false }, /confirm: true/)
        assert.equal(await scalar(conn, 'select status as value from public.leave_requests where id=$1', [approvedId]), 'approved')
        assert.equal(await call('staff', 'cancel_leave', { ...cancel, confirm: true }), 'cancel_requested')

        const rejectedId = await call('staff', 'submit_leave', { ...submission, confirm: true })
        const pmRejectQueue = await join('pm', 'list_pending_approvals', {})
        const pmRejectEntry = pmRejectQueue.find(row => row.request_id === rejectedId)
        assert.ok(pmRejectEntry && typeof pmRejectEntry.approval_id === 'string')
        assert.equal(await call('pm', 'decide_approval', {
          approval_id: pmRejectEntry.approval_id, decision: 'rejected', note: 'TEST-ABS-REJECT-NOTE', confirm: true,
        }), 'rejected')
        assert.equal(await scalar(conn, 'select status as value from public.leave_requests where id=$1', [rejectedId]), 'rejected')
        pass('T-13 ' + transportName + ' 9 tools, role scope, privacy, confirmation, preview, decide_approval and both cancellation paths')
      } finally {
        await Promise.all(Object.values(clients).map(client => client.close()))
      }
    }
  } finally {
    server.closeAllConnections()
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
}
