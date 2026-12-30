import { lazy, Suspense, useEffect, useState } from 'react'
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
import { loadProfile, registerDevice, supabase, type Profile as Employee } from '../lib/account'

const LeavePages = lazy(() => import('../features/leave/LeavePages').then(module => ({ default: module.LeavePages })))
const ReviewPages = lazy(() => import('../features/review/ReviewPages').then(module => ({ default: module.ReviewPages })))
const leaveTitles = { account: 'Beranda', apply: 'Ajukan cuti', requests: 'Cuti saya', balance: 'Riwayat saldo' }
const titles = { home: '', ...leaveTitles, ...reviewTitles, settings: 'Pengaturan', login: 'Masuk', recover: 'Lupa kata sandi', profile: 'Profil' }
const requestRoute = /^#\/cuti-saya\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/ubah)?$/i
const reviewRequestRoute = /^#\/(persetujuan|pembatalan)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i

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
  const [account, setAccount] = useState<{ profile: Employee; device: string } | null>(null)
  const [checking, setChecking] = useState(!!supabase)
  const [accountError, setAccountError] = useState('')
  const [toast, setToast] = useState('')
  const [recovered, setRecovered] = useState(false)
  const [retry, setRetry] = useState(0)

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

    async function validate(refresh = false) {
      if (!authId || running) return
      const attempt = ++generation
      running = true
      if (!refresh) setChecking(true)
      try {
        const profile = await loadProfile(authId)
        if (!alive || attempt !== generation) return
        if (!profile) {
          setAccountError('Sesi telah berakhir atau akun Anda nonaktif. Silakan masuk kembali.')
          setAccount(null)
          await client!.auth.signOut({ scope: 'local' })
          return
        }
        if (refresh) {
          setAccount(current => current && { ...current, profile })
          return
        }
        const device = await registerDevice()
        if (alive && attempt === generation) {
          setAccount({ profile, device })
          setAccountError('')
        }
      } catch (error) {
        if (alive && attempt === generation && !refresh) setAccountError((error as Error).message)
      } finally {
        if (alive && attempt === generation) {
          running = false
          setChecking(false)
        }
      }
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? null
      if (event === 'INITIAL_SESSION' || authId !== next) {
        generation++
        running = false
        authId = next
        setAccount(null)
        setChecking(!!next)
        window.clearTimeout(initialCheck)
        if (next) initialCheck = window.setTimeout(() => void validate(), 0)
      }
    })
    const recheck = () => { if (document.visibilityState === 'visible') void validate(true) }
    document.addEventListener('visibilitychange', recheck)
    const interval = window.setInterval(recheck, 30_000)
    return () => {
      alive = false
      subscription.unsubscribe()
      window.clearTimeout(initialCheck)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [retry])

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
    setAccount(null)
    setAccountError('')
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
    {page === 'home' && <Home />}
    {page === 'login' && <Login recovered={recovered} onLogin={() => {
      setRecovered(false)
      setAccountError('')
      setRetry(value => value + 1)
      window.location.hash = '#/beranda'
    }} />}
    {page === 'recover' && <Recovery onDone={() => { setRecovered(true); window.location.hash = '#/masuk' }} />}
    {page === 'settings' && <Settings key={account?.profile.id ?? 'guest'} theme={theme} setTheme={setTheme}
      profile={account?.profile ?? null} device={account?.device ?? null} signOut={signOut} notify={setToast} />}
    {page === 'profile' && account && <Profile employee={account.profile} />}
    {isLeavePage(page) && account && <Suspense fallback={<main id="main" className="leave-shell" tabIndex={-1}>
      <h1>{title}</h1><p role="status">Memuat halaman…</p>
    </main>}>
      <LeavePages key={account.profile.id} page={page} employee={account.profile.id}
        role={account.profile.role} requestId={requestMatch?.[1]} editing={!!requestMatch?.[2]} />
    </Suspense>}
    {isReviewPage(page) && account && <Suspense fallback={<main id="main" className="leave-shell" tabIndex={-1}>
      <h1>{title}</h1><p role="status">Memuat halaman?</p>
    </main>}>
      <ReviewPages key={account.profile.id + account.profile.role} page={page} role={account.profile.role} requestId={reviewMatch?.[2]} />
    </Suspense>}
    {(page === 'profile' || isLeavePage(page) || isReviewPage(page)) && !account &&
      <main id="main" className="home-shell" tabIndex={-1}>
        <Card className="home-card" aria-labelledby="profile-loading"><h1 id="profile-loading">{title}</h1>
          {checking ? <p role="status">Memuat profil…</p> :
            <div className="account-form">
              <p>{accountError || 'Masuk untuk melanjutkan.'}</p>
              <div className="form-actions">
                <a className="button button-primary" href="#/masuk">Masuk</a>
                {accountError && <Button variant="secondary" onClick={() => setRetry(value => value + 1)}>Coba lagi</Button>}
              </div>
            </div>}
        </Card>
      </main>}
    {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
  </>
}
