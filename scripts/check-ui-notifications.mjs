import assert from 'node:assert/strict'
import { expect } from '@playwright/test'

const request = '81000000-0000-4000-8000-000000000001'
const recipient = '10000000-0000-4000-8000-000000000001'

export function mockNotifications() {
  const rows = [
    { id: 'notification-1', recipient_id: recipient, title: 'Pengajuan cuti baru', body: 'Pengajuan menunggu keputusan Anda.',
      type: 'approval_needed', reference_request_id: request, is_read: false, created_at: '2026-12-30T10:00:00Z' },
    { id: 'notification-2', recipient_id: recipient, title: 'Pengajuan tercatat', body: 'Informasi cuti telah diterima.',
      type: 'info_notice', reference_request_id: null, is_read: true, created_at: '2026-12-30T09:00:00Z' },
  ]
  const calls = []
  let socket
  let active
  let nextId = 3

  function routeSocket(ws) {
    socket = ws
    ws.onClose(() => { active = undefined })
    ws.onMessage(message => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(message)
      const reply = (response = {}) => ws.send(JSON.stringify([joinRef,ref,topic,'phx_reply',{status:'ok',response}]))
      if (event === 'phx_join') {
        const filters = payload.config.postgres_changes
        if (filters.every(filter => filter.table === 'leave_calendar_revision')) {
          reply({ postgres_changes: filters.map(filter => ({ ...filter, id: 99 })) })
          return
        }
        for (const filter of filters) {
          assert.equal(filter.filter, 'recipient_id=eq.' + recipient)
          assert.equal(filter.table, 'notifications')
        }
        const subscriptions = filters.map((filter,index) => ({...filter,id: index + 1}))
        active = { joinRef, topic, insertId: subscriptions.find(sub => sub.event === 'INSERT' || sub.event === '*')?.id }
        reply({ postgres_changes: subscriptions })
      } else if (event === 'heartbeat' || event === 'phx_leave') reply()
    })
  }

  function receive() {
    assert.ok(active && socket)
    const row = { ...rows[1], id: 'notification-' + nextId++, title: 'Status cuti diperbarui',
      type: 'approved', is_read: false, created_at: '2026-12-30T11:00:00Z' }
    rows.unshift(row)
    socket.send(JSON.stringify([active.joinRef,null,active.topic,'postgres_changes',{
      ids: [active.insertId], data: { schema:'public', table:'notifications', type:'INSERT', commit_timestamp:row.created_at,
        columns:[], record:row, old_record:{} },
    }]))
  }

  function route({ pathname, url, body, request: httpRequest, send, route: intercepted }) {
    if (pathname.endsWith('/notifications')) {
      assert.equal(url.searchParams.get('recipient_id'), 'eq.' + recipient)
      const filtered = url.searchParams.get('is_read') ? rows.filter(row => !row.is_read) : rows
      if (httpRequest.method() === 'HEAD') return intercepted.fulfill({
        status: 200, headers: { 'Content-Range': filtered.length ? '0-0/' + filtered.length : '*/0', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range' },
      })
      return send(filtered)
    }
    if (pathname.endsWith('/fn_read_notification')) {
      calls.push(body.p_notification)
      rows.find(row => row.id === body.p_notification).is_read = true
      return send(null)
    }
    if (pathname.endsWith('/fn_read_all_notifications')) {
      calls.push('all')
      for (const row of rows) row.is_read = true
      return send(null)
    }
  }

  return { route, routeSocket, receive, calls, joined: () => !!active, cleanup: () => { rows.length = 0; return rows.length } }
}

export async function verifyNotifications({ page, origin, service, screenshot, login }) {
  const bell = () => page.getByRole('link', {name: /^Pusat notifikasi/i})
  await login(page, 'PM', undefined, false)
  await expect.poll(service.joined).toBe(true)
  await expect(bell()).toHaveAccessibleName('Pusat notifikasi, 1 belum dibaca')
  await bell().click()
  await expect(page.getByRole('heading', {name:'Pusat Notifikasi'})).toBeVisible()
  await expect(page.getByText('Pengajuan tercatat')).toBeVisible()
  await screenshot('notifikasi')
  await page.getByRole('button',{name:'Belum dibaca',exact:true}).click()
  await expect(page.getByText('Pengajuan tercatat')).toHaveCount(0)
  service.receive()
  await expect(bell()).toHaveAccessibleName('Pusat notifikasi, 2 belum dibaca', {timeout: 5000})
  await expect(page.getByText('Status cuti diperbarui')).toBeVisible()
  await screenshot('belum-dibaca')
  await page.getByRole('link', {name:/Pengajuan cuti baru/}).click()
  await expect(page).toHaveURL(origin + '#/persetujuan/' + request)
  await expect(page.getByText('CT-2027-101')).toBeVisible()
  assert.deepEqual(service.calls,['notification-1'])
  await bell().click()
  await page.getByRole('button',{name:'Tandai semua dibaca'}).click()
  await expect(page.getByText('Semua sudah dibaca')).toBeVisible()
  await expect(bell()).toHaveAccessibleName('Pusat notifikasi')
  await screenshot('notifikasi-kosong')

  await page.getByRole('link',{name:'Pengaturan'}).click()
  const inapp = page.getByRole('switch',{name:'Dalam aplikasi'})
  await expect(inapp).toBeChecked()
  await inapp.click()
  await expect(inapp).not.toBeChecked()
  await expect(page.getByText('Preferensi notifikasi disimpan.')).toBeVisible()
  await screenshot('preferensi-notifikasi')
  service.receive()
  await expect(bell()).toHaveAccessibleName('Pusat notifikasi')
  await inapp.click()
  await expect(bell()).toHaveAccessibleName('Pusat notifikasi, 1 belum dibaca')
  assert.deepEqual(service.calls,['notification-1','all'])
}
