import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/account'
import { windowsNative } from './native'

const columns = 'id,title,body,type,reference_request_id,is_read,created_at'
export type Notification = {
  id: string
  title: string
  body: string
  type: string
  reference_request_id: string | null
  is_read: boolean
  created_at: string
}

export const pageSize = 30

export function useNotifications(recipient: string | undefined, windowsEnabled: boolean, unreadOnly: boolean, limit: number) {
  const client = supabase
  const [snapshot, setSnapshot] = useState<{ recipient: string; rows: Notification[]; unread: number }>()
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(value => value + 1)
  const windowsPreference = useRef(windowsEnabled)
  windowsPreference.current = windowsEnabled

  useEffect(() => {
    if (!client || !recipient) return
    let disposed = false
    const seen = new Set<string>()
    const filter = { schema: 'public', table: 'notifications', filter: 'recipient_id=eq.' + recipient }
    const channel = client.channel('absenta-notifications:' + recipient)
      .on('postgres_changes', { event: 'UPDATE', ...filter }, () => { if (!disposed) refresh() })
      .on('postgres_changes', { event: 'DELETE', ...filter }, () => { if (!disposed) refresh() })
      .on('postgres_changes', { event: 'INSERT', ...filter }, event => {
        if (disposed) return
        refresh()
        if (!windowsNative || !windowsPreference.current) return
        const row = event.new as Notification
        if (seen.has(row.id)) return
        if (seen.size >= 200) {
          const earliest = seen.values().next().value
          if (earliest) seen.delete(earliest)
        }
        seen.add(row.id)
        void invoke('show_windows_notification', {
          title: row.title, body: row.body, requestId: row.reference_request_id, kind: row.type,
        }).catch(() => {})
      })
      .subscribe(status => { if (status === 'SUBSCRIBED' && !disposed) refresh() })
    const timer = window.setInterval(refresh, 30_000)
    window.addEventListener('online', refresh)
    return () => {
      disposed = true
      window.clearInterval(timer)
      window.removeEventListener('online', refresh)
      void client.removeChannel(channel)
    }
  }, [client, recipient])

  useEffect(() => {
    if (!client || !recipient) return
    const controller = new AbortController()
    let rows = client.from('notifications').select(columns).eq('recipient_id', recipient)
    if (unreadOnly) rows = rows.eq('is_read', false)
    void Promise.all([
      rows.order('created_at', { ascending: false }).order('id', { ascending: false })
        .limit(limit + 1).abortSignal(controller.signal).overrideTypes<Notification[], { merge: false }>(),
      client.from('notifications').select('id', { count: 'exact', head: true })
        .eq('recipient_id', recipient).eq('is_read', false).abortSignal(controller.signal),
    ]).then(([list, count]) => {
      if (controller.signal.aborted) return
      setError(!!(list.error || count.error))
      if (!list.error && !count.error) setSnapshot({ recipient, rows: list.data, unread: count.count ?? 0 })
    })
    return () => controller.abort()
  }, [client, recipient, revision, unreadOnly, limit])

  const ownSnapshot = recipient && snapshot?.recipient === recipient ? snapshot : undefined
  return { rows: ownSnapshot?.rows, unread: ownSnapshot?.unread ?? 0, error, refresh }
}
