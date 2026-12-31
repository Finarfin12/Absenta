import { useState, type MouseEvent } from 'react'
import { Bell, ChevronLeft, Download } from 'lucide-react'
import { Button, Card } from '../../components/ui'
import { supabase } from '../../lib/account'
import { openUpdateDownloadUrl, type UpdateInfo } from '../../lib/updater'
import { notificationRoute } from './routes'
import type { Notification } from './useNotifications'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function NotificationBell({ unread, current }: { unread: number; current: boolean }) {
  return <a className="button button-icon notification-bell" href="#/notifikasi"
    aria-current={current ? 'page' : undefined}
    aria-label={unread ? `Pusat notifikasi, ${unread} belum dibaca` : 'Pusat notifikasi'}>
    <Bell size={20} aria-hidden="true" />
    {unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
  </a>
}

export function NotificationCenter({ rows, unread, unreadOnly, setUnreadOnly, loadMore, more, error, refresh, updateInfo, updateUnread, onMarkUpdateRead }: {
  rows: Notification[] | undefined
  unread: number
  unreadOnly: boolean
  setUnreadOnly: (value: boolean) => void
  loadMore: () => void
  more: boolean
  error: boolean
  refresh: () => void
  updateInfo?: UpdateInfo | null
  updateUnread?: boolean
  onMarkUpdateRead?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const showUpdateItem = !!updateInfo && (!unreadOnly || !!updateUnread)
  const totalUnread = unread + (updateUnread ? 1 : 0)
  const hasRead = !!rows?.some(row => row.is_read)

  async function mark(id?: string) {
    if (!id && updateUnread) onMarkUpdateRead?.()
    if (!supabase || (!id && !unread)) return true
    setBusy(true)
    setActionError('')
    const { error } = id
      ? await supabase.rpc('fn_read_notification', { p_notification: id })
      : await supabase.rpc('fn_read_all_notifications')
    setBusy(false)
    if (error) {
      setActionError('Notifikasi belum bisa ditandai. Coba lagi.')
      return false
    }
    refresh()
    return true
  }

  async function clearRead() {
    if (!supabase || !hasRead || busy) return
    setBusy(true)
    setActionError('')
    const { error } = await supabase.rpc('fn_clear_read_notifications')
    setBusy(false)
    if (error) {
      setActionError('Notifikasi belum bisa dihapus. Coba lagi.')
      return
    }
    refresh()
  }

  async function handleUpdateAction() {
    if (!updateInfo) return
    onMarkUpdateRead?.()
    setActionError('')
    if (updateInfo.mode === 'desktop' && updateInfo.install) {
      setBusy(true)
      try {
        await updateInfo.install()
      } catch {
        setActionError('Pembaruan gagal dipasang. Coba lagi nanti.')
        setBusy(false)
      }
      return
    }
    if (updateInfo.downloadUrl) {
      try {
        await openUpdateDownloadUrl(updateInfo.downloadUrl)
      } catch {
        setActionError('Tautan unduhan belum bisa dibuka.')
      }
    }
  }

  async function open(event: MouseEvent, row: Notification, route: string | null) {
    if (route && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return
    event.preventDefault()
    if (busy) return
    if (!row.is_read && !await mark(row.id)) return
    if (route) window.location.hash = route
  }

  return <main id="main" className="settings-shell" tabIndex={-1}>
    <div className="settings-heading">
      <a className="back-link" href="#/beranda"><ChevronLeft size={18} aria-hidden="true" />Beranda</a>
      <h1>Pusat Notifikasi</h1>
    </div>
    <Card className="notification-center">
      <div className="notification-tools">
        <div role="group" aria-label="Filter notifikasi">
          <Button variant="secondary" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>Semua</Button>
          <Button variant="secondary" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Belum dibaca</Button>
        </div>
        <div role="group" aria-label="Aksi notifikasi">
          <Button variant="secondary" disabled={!totalUnread || busy} onClick={() => void mark()}>Tandai semua dibaca</Button>
          <Button variant="secondary" disabled={!hasRead || busy} onClick={() => void clearRead()}>Hapus yang dibaca</Button>
        </div>
      </div>
      {actionError && <p role="alert" className="field-error">{actionError}</p>}
      {error && <div className="notification-state">
        <p role="alert">Notifikasi belum bisa dimuat.</p><Button variant="secondary" onClick={refresh}>Coba lagi</Button>
      </div>}
      {!rows && !error && !showUpdateItem && <p className="notification-state" role="status">Memuat notifikasi...</p>}
      {rows?.length === 0 && !showUpdateItem && <div className="notification-state">
        <Bell size={24} aria-hidden="true" />
        <strong>{unreadOnly ? 'Semua sudah dibaca' : 'Belum ada notifikasi'}</strong>
        {!unreadOnly && <p>Pembaruan pengajuan cuti akan muncul di sini.</p>}
      </div>}
      {(showUpdateItem || !!rows?.length) && <ul className="notification-list">
        {showUpdateItem && updateInfo && <li key={`app-update-${updateInfo.version}`}>
          <div className="notification-item">
            <span className="notification-row-heading">
              <strong>Pembaruan Absenta v{updateInfo.version} tersedia</strong>
              {updateUnread && <small>Belum dibaca</small>}
            </span>
            <span>{updateInfo.notes || 'Versi terbaru Absenta siap dipasang.'}</span>
            <div className="form-actions">
              <Button disabled={busy} onClick={() => void handleUpdateAction()}>
                <Download size={16} aria-hidden="true" />
                {updateInfo.mode === 'desktop' ? (busy ? 'Memasang…' : 'Perbarui & mulai ulang') : 'Unduh pembaruan'}
              </Button>
            </div>
          </div>
        </li>}
        {(rows ?? []).map(row => {
          const route = notificationRoute(row.reference_request_id, row.type)
          const content = <>
            <span className="notification-row-heading"><strong>{row.title}</strong>{!row.is_read && <small>Belum dibaca</small>}</span>
            <span>{row.body}</span>
            <time dateTime={row.created_at}>{date.format(new Date(row.created_at))}</time>
          </>
          return <li key={row.id}>
            {route ? <a className="notification-item" href={route} onClick={event => void open(event, row, route)}>{content}</a>
              : row.is_read ? <div className="notification-item">{content}</div>
                : <button className="notification-item" type="button" disabled={busy} onClick={event => void open(event, row, null)}>{content}</button>}
          </li>
        })}
      </ul>}
      {more && <div className="notification-state"><Button variant="secondary" onClick={loadMore}>Muat lagi</Button></div>}
    </Card>
  </main>
}
