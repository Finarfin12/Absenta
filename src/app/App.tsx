import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { LogIn, Settings as SettingsIcon, UserRound } from 'lucide-react'
import { reviewTitles, type ReviewPage } from './LeaveNav'
import { BrandMark } from './Brand'
import { useTheme } from './theme'
import { Home } from '../features/public-home/Home'
import { Settings } from '../features/settings/Settings'
import { Login, Recovery } from '../features/auth/Auth'
import { Profile } from '../features/profile/Profile'
import type { LeavePage } from '../features/leave/LeavePages'
import { Button, Card, Toast } from '../components/ui'
import { canManageAdministration, loadProfile, registerDevice, supabase, type Preferences, type Profile as Employee } from '../lib/account'
import { clearAccountCache, readAccountCache, writeAccountCache, type CachedAccount } from '../lib/sessionCache'
import { checkForAppUpdate, openUpdateDownloadUrl, type UpdateInfo } from '../lib/updater'

import { NotificationBell, NotificationCenter } from '../features/notifications/NotificationCenter'
import { useNativeNotifications } from '../features/notifications/native'
import { hasUnreadDbUpdate, ownRequestRoute as requestRoute } from '../features/notifications/routes'
import { pageSize, useNotifications } from '../features/notifications/useNotifications'

const LeavePages = lazy(() => import('../features/leave/LeavePages').then(module => ({ default: module.LeavePages })))
const ReviewPages = lazy(() => import('../features/review/ReviewPages').then(module => ({ default: module.ReviewPages })))
const leaveTitles = { account: 'Beranda', apply: 'Ajukan cuti', requests: 'Cuti saya', balance: 'Riwayat saldo' }
const titles = { home: '', ...leaveTitles, ...reviewTitles, settings: 'Pengaturan', notifications: 'Pusat Notifikasi', login: 'Masuk', recover: 'Lupa kata sandi', profile: 'Profil' }
const reviewRequestRoute = /^#\/(persetujuan|pembatalan)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i
export const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

function isReviewPage(page: keyof typeof titles): page is ReviewPage {
  return Object.hasOwn(reviewTitles, page)
}

function isLeavePage(page: keyof typeof titles): page is LeavePage {
  return Object.hasOwn(leaveTitles, page)
}

function readPage(location: string): keyof typeof titles {
  if (requestRoute.test(location)) return 'requests'
  const review = reviewRequestRoute.exec(location)
  if (review) return review[1].toLowerCase() === 'pembatalan' ? 'cancellations' : 'reviews'
  switch (location) {
    case '#/persetujuan': return 'reviews'
    case '#/administrasi': return 'admin'
    case '#/pembatalan': return 'cancellations'
    case '#/laporan': return 'reports'
    case '#/notifikasi': return 'notifications'
    case '#/pengaturan': return 'settings'
    case '#/masuk': return 'login'
    case '#/lupa-kata-sandi': return 'recover'
    case '#/profil': return 'profile'
    case '#/beranda': return 'account'
    case '#/ajukan-cuti': return 'apply'
    case '#/cuti-saya': return 'requests'
    case '#/riwayat-saldo': return 'balance'
    default: return 'home'
  }
}

export function App() {
  const { theme, setTheme } = useTheme()
  const [location, setLocation] = useState(window.location.hash)
  const page = readPage(location)
  const requestMatch = requestRoute.exec(location)
  const reviewMatch = reviewRequestRoute.exec(location)
  const title = reviewMatch ? 'Detail pengajuan' : requestMatch ? requestMatch[2] ? 'Ubah pengajuan' : 'Detail Pengajuan' : titles[page]
  const [initialCache] = useState<CachedAccount | null>(() => readAccountCache())
  const cachedRef = useRef<CachedAccount | null>(initialCache)
  const [account, setAccount] = useState<{ profile: Employee; device: string } | null>(
    () => initialCache ? { profile: initialCache.profile, device: initialCache.device } : null,
  )
  const accountRef = useRef<{ profile: Employee; device: string } | null>(account)
  const authIdRef = useRef<string | null>(initialCache?.authId ?? null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [notificationLimit, setNotificationLimit] = useState(pageSize)
  const pendingRoute = useRef<string | null>(null)
  const preferences = account?.profile.notification_preferences
  const notifications = useNotifications(account?.profile.id, preferences?.windows !== false, unreadOnly, notificationLimit)
  useNativeNotifications(account?.device, preferences?.android !== false, route => {
    if (!account) pendingRoute.current = route
    window.location.hash = route
  })

  function updatePreferences(next: Preferences) {
    setAccount(current => {
      if (!current) return current
      const updated = { ...current, profile: { ...current.profile, notification_preferences: next } }
      accountRef.current = updated
      if (authIdRef.current) {
        const entry = { authId: authIdRef.current, profile: updated.profile, device: updated.device }
        cachedRef.current = { ...entry, cachedAt: Date.now() }
        writeAccountCache(entry)
      }
      return updated
    })
  }

  const [checking, setChecking] = useState(() => !!supabase && !initialCache)
  const [accountError, setAccountError] = useState('')
  const [toast, setToast] = useState('')
  const [recovered, setRecovered] = useState(false)
  const [retry, setRetry] = useState(0)
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [updateDismissed, setUpdateDismissed] = useState(false)
  const [updateBusy, setUpdateBusy] = useState(false)
  const [updateReadVersion, setUpdateReadVersion] = useState<string>(() => {
    try { return window.localStorage.getItem('absenta:update-read-version') ?? '' } catch { return '' }
  })
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  const hasUnreadUpdate = !!updateInfo && updateReadVersion !== updateInfo.version
  const localUpdateUnread = hasUnreadUpdate && !hasUnreadDbUpdate(notifications.rows, updateInfo?.version)
  function markUpdateRead() {
    if (!updateInfo) return
    setUpdateReadVersion(updateInfo.version)
    try { window.localStorage.setItem('absenta:update-read-version', updateInfo.version) } catch { /* ignore */ }
  }

  useEffect(() => {
    const onOffline = () => setOffline(true)
    const onOnline = () => setOffline(false)
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
    }
  }, [])

  useEffect(() => {
    let active = true
    const runCheck = () => {
      void checkForAppUpdate({ silent: true }).then(info => {
        if (active && info) setUpdateInfo(info)
      })
    }
    runCheck()
    const interval = window.setInterval(runCheck, UPDATE_CHECK_INTERVAL_MS)
    window.addEventListener('online', runCheck)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('online', runCheck)
    }
  }, [])

  useEffect(() => {
    const navigate = () => {
      setLocation(window.location.hash)
      setToast('')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    document.title = title ? title + ' | Absenta' : 'Absenta'
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [location, title])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let authId: string | null = null
    let alive = true
    let generation = 0
    let initialCheck: number | undefined
    let running = false

    async function validate(options: { background?: boolean } = {}) {
      const background = options.background === true
      if (!authId || running) return
      const attempt = ++generation
      running = true
      if (!background && !accountRef.current) setChecking(true)
      try {
        let profile = await loadProfile(authId)
        if (!alive || attempt !== generation) return
        if (!profile) {
          const refreshed = await client!.auth.refreshSession()
          if (!alive || attempt !== generation) return
          const refreshedId = !refreshed.error ? refreshed.data.session?.user.id ?? null : null
          if (refreshedId) {
            authId = refreshedId
            authIdRef.current = refreshedId
            profile = await loadProfile(authId)
            if (!alive || attempt !== generation) return
          }
          if (!profile) {
            clearAccountCache()
            cachedRef.current = null
            authIdRef.current = null
            accountRef.current = null
            setAccountError('Sesi telah berakhir atau akun Anda nonaktif. Silakan masuk kembali.')
            setAccount(null)
            await client!.auth.signOut({ scope: 'local' })
            return
          }
        }
        const current = accountRef.current
        if (current?.device && background) {
          const nextEntry = { authId, profile, device: current.device }
          cachedRef.current = { ...nextEntry, cachedAt: Date.now() }
          writeAccountCache(nextEntry)
          accountRef.current = { profile, device: current.device }
          setAccount({ profile, device: current.device })
          setAccountError('')
          try {
            const refreshedDevice = await registerDevice()
            if (alive && attempt === generation && refreshedDevice !== current.device) {
              const updatedEntry = { authId, profile, device: refreshedDevice }
              cachedRef.current = { ...updatedEntry, cachedAt: Date.now() }
              writeAccountCache(updatedEntry)
              accountRef.current = { profile, device: refreshedDevice }
              setAccount({ profile, device: refreshedDevice })
            }
          } catch {
            // Best-effort device touch during background validation.
          }
          return
        }
        const device = await registerDevice()
        if (alive && attempt === generation) {
          const nextEntry = { authId, profile, device }
          cachedRef.current = { ...nextEntry, cachedAt: Date.now() }
          writeAccountCache(nextEntry)
          accountRef.current = { profile, device }
          setAccount({ profile, device })
          setAccountError('')
        }
      } catch (error) {
        if (alive && attempt === generation && !accountRef.current) {
          setAccountError((error as Error).message)
        }
      } finally {
        if (alive && attempt === generation) {
          running = false
          setChecking(false)
        }
      }
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null
      if (next === null) {
        generation++
        running = false
        authId = null
        authIdRef.current = null
        clearAccountCache()
        cachedRef.current = null
        accountRef.current = null
        setAccount(null)
        setChecking(false)
        window.clearTimeout(initialCheck)
        return
      }
      if (event === 'INITIAL_SESSION' || authId !== next) {
        generation++
        running = false
        authId = next
        authIdRef.current = next
        window.clearTimeout(initialCheck)
        if (cachedRef.current?.authId === next && accountRef.current) {
          setChecking(false)
          initialCheck = window.setTimeout(() => void validate({ background: true }), 0)
        } else {
          clearAccountCache()
          cachedRef.current = null
          accountRef.current = null
          setAccount(null)
          setChecking(true)
          initialCheck = window.setTimeout(() => void validate({ background: false }), 0)
        }
      }
    })
    const recheck = () => {
      if (document.visibilityState === 'visible') {
        void validate({ background: !!accountRef.current })
      }
    }
    document.addEventListener('visibilitychange', recheck)
    const interval = window.setInterval(() => {
      void validate({ background: !!accountRef.current })
    }, 30_000)
    return () => {
      alive = false
      subscription.unsubscribe()
      window.clearTimeout(initialCheck)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [retry])

  useEffect(() => {
    if (account && (page === 'home' || page === 'login')) {
      window.location.hash = pendingRoute.current ?? '#/beranda'
      pendingRoute.current = null
    }
  }, [account, page])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4500)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function signOut() {
    if (account) {
      const revocation = await supabase!.rpc('fn_revoke_device', { p_device: account.device })
      if (revocation.error) {
        setToast('Perangkat belum bisa dikeluarkan. Coba lagi.')
        return
      }
    }
    const { error } = await supabase!.auth.signOut({ scope: 'local' })
    if (error) {
      setToast('Sesi belum bisa ditutup. Coba lagi.')
      return
    }
    clearAccountCache()
    cachedRef.current = null
    authIdRef.current = null
    accountRef.current = null
    setAccount(null)
    setAccountError('')
    pendingRoute.current = null
    window.location.hash = '#/'
  }

  return <>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault()
      document.getElementById('main')?.focus()
    }}>Lewati ke konten</a>
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href={account ? '#/beranda' : '#/'} aria-label="Absenta, Beranda"><BrandMark /><span>Absenta</span></a>
        <nav aria-label="Navigasi utama">
          {account && <NotificationBell current={page === 'notifications'} unread={(preferences?.inapp === false ? 0 : notifications.unread) + (localUpdateUnread ? 1 : 0)} />}
          <a className="button button-settings" href="#/pengaturan" aria-label="Pengaturan"
            aria-current={page === 'settings' ? 'page' : undefined}>
            <SettingsIcon size={19} aria-hidden="true" /><span>Pengaturan</span>
          </a>
          {account ? <a className="button button-secondary" href="#/profil" aria-current={page === 'profile' ? 'page' : undefined}>
            <UserRound size={18} aria-hidden="true" />Profil
          </a> : page !== 'login' && <a className="button button-secondary" href="#/masuk"><LogIn size={18} aria-hidden="true" />Masuk</a>}
        </nav>
      </div>
    </header>
    {offline && <div className="offline-banner" role="status">Sedang offline. Perubahan akan tersedia setelah koneksi kembali.</div>}
    {updateInfo && !updateDismissed && <div className="update-banner" role="status">
      <span>Pembaruan Absenta <strong>v{updateInfo.version}</strong> tersedia.</span>
      <div className="update-banner-actions">
        {updateInfo.mode === 'desktop' && updateInfo.install ? (
          <Button disabled={updateBusy} onClick={async () => {
            setUpdateBusy(true)
            try { await updateInfo.install!() } catch { setToast('Pembaruan gagal dipasang. Coba lagi.'); setUpdateBusy(false) }
          }}>{updateBusy ? 'Memasang…' : 'Perbarui & mulai ulang'}</Button>
        ) : updateInfo.downloadUrl ? (
          <Button onClick={() => void openUpdateDownloadUrl(updateInfo.downloadUrl!).catch(() => setToast('Tautan unduhan belum bisa dibuka.'))}>
            Unduh pembaruan
          </Button>
        ) : null}
        <Button variant="secondary" disabled={updateBusy} onClick={() => setUpdateDismissed(true)}>Nanti</Button>
      </div>
    </div>}
    {page === 'home' && <Home />}
    {page === 'login' && <Login recovered={recovered} onLogin={() => {
      setRecovered(false)
      setAccountError('')
      setRetry(value => value + 1)
      window.location.hash = pendingRoute.current ?? '#/beranda'
      pendingRoute.current = null
    }} />}
    {page === 'recover' && <Recovery onDone={() => { setRecovered(true); window.location.hash = '#/masuk' }} />}
    {page === 'settings' && <Settings key={account?.profile.id ?? 'guest'} theme={theme} setTheme={setTheme}
      profile={account?.profile ?? null} device={account?.device ?? null} signOut={signOut} notify={setToast}
      onPreferences={updatePreferences} updateInfo={updateInfo} onUpdateFound={info => { setUpdateInfo(info); if (info) setUpdateDismissed(false) }} />}
    {page === 'notifications' && account && <NotificationCenter key={account.profile.id}
      rows={notifications.rows?.slice(0, notificationLimit)} unread={notifications.unread} unreadOnly={unreadOnly}
      setUnreadOnly={value => { setUnreadOnly(value); setNotificationLimit(pageSize) }}
      loadMore={() => setNotificationLimit(value => value + pageSize)}
      more={(notifications.rows?.length ?? 0) > notificationLimit} error={notifications.error} refresh={notifications.refresh}
      updateInfo={updateInfo} updateUnread={localUpdateUnread} onMarkUpdateRead={markUpdateRead} />}
    {page === 'profile' && account && <Profile employee={account.profile} signOut={signOut} />}
    {isLeavePage(page) && account && <Suspense fallback={<main id="main" className="leave-shell" tabIndex={-1}>
      <h1>{title}</h1><p role="status">Memuat halaman…</p>
    </main>}>
      <LeavePages key={account.profile.id} page={page} employee={account.profile.id}
        role={account.profile.role} canManageAdmin={canManageAdministration(account.profile)}
        profile={account.profile} requestId={requestMatch?.[1]} editing={!!requestMatch?.[2]} />
    </Suspense>}
    {isReviewPage(page) && account && <Suspense fallback={<main id="main" className="leave-shell" tabIndex={-1}>
      <h1>{title}</h1><p role="status">Memuat halaman…</p>
    </main>}>
      <ReviewPages key={account.profile.id + account.profile.role} page={page} role={account.profile.role}
        canManageAdmin={canManageAdministration(account.profile)} requestId={reviewMatch?.[2]} />
    </Suspense>}
    {(page === 'profile' || page === 'notifications' || isLeavePage(page) || isReviewPage(page)) && !account &&
      <main id="main" className="home-shell" tabIndex={-1}>
        <Card className="home-card" aria-labelledby="profile-loading"><h1 id="profile-loading">{title}</h1>
          {checking ? <p role="status">Memuat profil…</p> :
            <div className="account-form">
              <p>{accountError || 'Masuk untuk melanjutkan.'}</p>
              <div className="form-actions">
                <a className="button button-primary" href="#/masuk" onClick={() => {
                  if (requestMatch || reviewMatch) pendingRoute.current = location
                }}>Masuk</a>
                {accountError && <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>Coba lagi</Button>}
              </div>
            </div>}
        </Card>
      </main>}
    {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
  </>
}
