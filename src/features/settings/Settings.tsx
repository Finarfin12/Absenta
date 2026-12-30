import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Bell, ChevronLeft, Copy, Download, KeyRound, Laptop, LockKeyhole, LogOut, Monitor, Plug, RefreshCw, SlidersHorizontal, Smartphone } from 'lucide-react'
import { Badge, Button, Card, InputField, Modal, ThemeToggle } from '../../components/ui'
import { Megaphone } from 'lucide-react'
import type { Theme } from '../../app/theme'
import { canManageAdministration, supabase, supabaseUrl, type Preferences, type Profile } from '../../lib/account'
import { buildLocalStdioMcpConfig, buildRemoteHttpMcpConfig, getMcpEndpointUrl } from '../../lib/mcpConfig'
import { APP_VERSION, checkForAppUpdate, openUpdateDownloadUrl, type UpdateInfo } from '../../lib/updater'
import { emailError } from '../../lib/validation'
import { PasswordForm } from '../auth/Auth'

function Section({ id, icon, title, children }: { id: string; icon: ReactNode; title: string; children: ReactNode }) {
  return <Card className="settings-card" aria-labelledby={id}>
    <h2 id={id}><span className="section-icon" aria-hidden="true">{icon}</span>{title}</h2>
    {children}
  </Card>
}

const channels = [
  { key: 'inapp', label: 'Dalam aplikasi' },
  { key: 'windows', label: 'Desktop Windows' },
  { key: 'android', label: 'Push Android' },
] as const

type Device = { id: string; platform: string; device_name: string; last_active_at: string }
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

function DeviceSection({ current, signOut, notify }: {
  current: string; signOut: () => Promise<void>; notify: (message: string) => void
}) {
  const [devices, setDevices] = useState<Device[]>()
  const [selected, setSelected] = useState<Device>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setError('')
    const result = await supabase!.from('device_tokens').select('id,platform,device_name,last_active_at')
      .eq('is_revoked', false).order('last_active_at', { ascending: false })
    if (result.error) setError('Daftar perangkat belum bisa dimuat.')
    else setDevices(result.data)
  }

  useEffect(() => { void load() }, [])

  async function revoke() {
    if (!selected) return
    setBusy(true)
    setError('')
    try {
      const { error } = await supabase!.rpc('fn_revoke_device', { p_device: selected.id })
      if (error) {
        setError('Perangkat belum bisa dikeluarkan. Coba lagi.')
        return
      }
      if (selected.id === current) {
        await signOut()
        return
      }
      setSelected(undefined)
      setDevices(items => items?.filter(device => device.id !== selected.id))
      notify('Perangkat dikeluarkan.')
    } finally {
      setBusy(false)
    }
  }

  return <Section id="devices" title="Perangkat Aktif" icon={<Smartphone size={19} />}>
    {!selected && error && <><p className="field-error" role="alert">{error}</p><Button variant="secondary" onClick={load}>Coba lagi</Button></>}
    {!devices && !error && <p role="status">Memuat perangkat…</p>}
    {devices?.length === 0 && <p>Tidak ada perangkat aktif.</p>}
    {devices?.map(device => <div className="settings-row device-row" key={device.id}>
      {device.platform === 'android' ? <Smartphone size={19} aria-hidden="true" /> : <Laptop size={19} aria-hidden="true" />}
      <span className="min-w-0 flex-1"><strong>{device.device_name} {device.id === current && <Badge tone="success">Saat ini</Badge>}</strong>
        <small>{date.format(new Date(device.last_active_at))}</small></span>
      <Button variant="secondary" onClick={() => { setError(''); setSelected(device) }}>Keluarkan perangkat</Button>
    </div>)}
    {selected && <Modal title="Keluarkan perangkat" onClose={() => { if (!busy) setSelected(undefined) }}>
      <p className="modal-copy">Sesi di {selected.device_name} akan ditutup.</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={() => setSelected(undefined)}>Batal</Button>
        <Button disabled={busy} onClick={revoke}>{busy ? 'Memproses…' : 'Keluarkan'}</Button>
      </div>
    </Modal>}
  </Section>
}

type Configuration = {
  approval_mode: 'parallel' | 'sequential'
  require_otp_public_balance: boolean
  default_annual_quota: number
  updated_at: string
}

function AppSettings({ notify }: { notify: (message: string) => void }) {
  const [config, setConfig] = useState<Configuration>()
  const [quota, setQuota] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const columns = 'approval_mode,require_otp_public_balance,default_annual_quota,updated_at'

  async function load() {
    setError('')
    const result = await supabase!.from('app_settings').select(columns).eq('id', 1).single()
      .overrideTypes<Configuration, { merge: false }>()
    if (result.error) setError('Pengaturan aplikasi belum bisa dimuat.')
    else {
      setConfig(result.data)
      setQuota(String(result.data.default_annual_quota))
    }
  }

  useEffect(() => { void load() }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config) return
    const value = Number(quota.replace(',', '.'))
    if (!quota.trim() || !Number.isFinite(value) || value < 0 || value > 999.5 || value % 0.5 !== 0) {
      setError('Isi kuota 0 sampai 999,5 hari dalam kelipatan 0,5.')
      return
    }
    setBusy(true)
    setError('')
    const { updated_at, ...settings } = config
    const { data, error } = await supabase!.from('app_settings')
      .update({ ...settings, default_annual_quota: value }).eq('id', 1).eq('updated_at', updated_at)
      .select(columns).maybeSingle().overrideTypes<Configuration, { merge: false }>()
    setBusy(false)
    if (error || !data) {
      setError(error ? 'Pengaturan belum tersimpan. Coba lagi.' : 'Pengaturan telah berubah. Muat ulang sebelum menyimpan.')
      return
    }
    setConfig(data)
    setQuota(String(data.default_annual_quota))
    notify('Pengaturan aplikasi disimpan.')
  }

  return <Section id="app-settings" title="Pengaturan Aplikasi" icon={<SlidersHorizontal size={19} />}>
    {config ? <form className="account-form" onSubmit={save} noValidate>
      <div className="field">
        <label htmlFor="approval-mode">Mode persetujuan</label>
        <select id="approval-mode" value={config.approval_mode}
          onChange={event => setConfig({ ...config, approval_mode: event.target.value as Configuration['approval_mode'] })}>
          <option value="parallel">Paralel</option>
          <option value="sequential">Berjenjang</option>
        </select>
      </div>
      <label className="settings-row notification-row"><strong>OTP cek saldo publik</strong><span className="switch">
        <input type="checkbox" role="switch" checked={config.require_otp_public_balance}
          onChange={event => setConfig({ ...config, require_otp_public_balance: event.target.checked })} />
        <span className="switch-track" aria-hidden="true" /></span></label>
      <InputField name="quota" label="Kuota tahunan" required inputMode="decimal" maxLength={5}
        value={quota} error={error.startsWith('Isi kuota') ? error : undefined}
        onChange={event => { setQuota(event.target.value); setError('') }} />
      {error && !error.startsWith('Isi kuota') && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan pengaturan'}</Button>
        <Button variant="secondary" disabled={busy} onClick={load}>Muat ulang</Button>
      </div>
    </form> : error ? <><p className="field-error" role="alert">{error}</p>
      <Button variant="secondary" onClick={load}>Coba lagi</Button></> : <p role="status">Memuat pengaturan…</p>}
  </Section>
}

function UpdateSection({ initialUpdate, onUpdateFound, canBroadcast }: {
  initialUpdate: UpdateInfo | null
  onUpdateFound: (info: UpdateInfo | null) => void
  canBroadcast: boolean
}) {
  const [update, setUpdate] = useState<UpdateInfo | null>(initialUpdate)
  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [broadcasting, setBroadcasting] = useState(false)
  const [broadcastStatus, setBroadcastStatus] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  useEffect(() => { setUpdate(initialUpdate) }, [initialUpdate])

  async function handleCheck() {
    setChecking(true)
    setStatus('')
    setError('')
    try {
      const next = await checkForAppUpdate({ silent: false })
      setUpdate(next)
      onUpdateFound(next)
      if (!next) setStatus('Aplikasi sudah menggunakan versi terbaru.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pembaruan belum bisa diperiksa.')
    } finally {
      setChecking(false)
    }
  }

  async function handleInstall() {
    if (!update?.install) return
    setInstalling(true)
    setError('')
    try {
      await update.install(setProgress)
    } catch {
      setError('Pembaruan gagal dipasang. Coba lagi nanti.')
      setInstalling(false)
    }
  }

  async function handleBroadcastRelease() {
    if (!supabase || broadcasting) return
    setBroadcasting(true)
    setBroadcastStatus('')
    setError('')
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{
        sent?: number
        eligible?: number
        push_sent?: number
        push_eligible?: number
      }>('broadcast-release-push', {
        body: {
          version: update?.version ?? APP_VERSION,
          notes: update?.notes ?? '',
        },
      })
      if (invokeError) {
        setError('Pengumuman pembaruan belum bisa dikirim. Coba lagi.')
        return
      }
      const sent = data?.push_sent ?? data?.sent ?? 0
      const eligible = data?.push_eligible ?? data?.eligible
      setBroadcastStatus(
        typeof eligible === 'number'
          ? `Pengumuman pembaruan terkirim ke ${sent} dari ${eligible} perangkat HP Android.`
          : `Pengumuman pembaruan terkirim ke ${sent} perangkat HP Android.`,
      )
    } catch {
      setError('Pengumuman pembaruan belum bisa dikirim. Periksa koneksi dan coba lagi.')
    } finally {
      setBroadcasting(false)
    }
  }

  return <Section id="updates" title="Versi & Pembaruan" icon={<RefreshCw size={19} />}>
    <div className="settings-row">
      <span><strong>Absenta v{APP_VERSION}</strong>{update && <> <Badge tone="success">v{update.version} tersedia</Badge></>}</span>
      <Button variant="secondary" disabled={checking || installing} onClick={() => void handleCheck()}>
        {checking ? 'Memeriksa…' : 'Periksa pembaruan'}
      </Button>
    </div>
    {status && <p role="status">{status}</p>}
    {broadcastStatus && <p className="announcement-status" role="status">{broadcastStatus}</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {update && <div className="account-form">
      {update.notes && <p>{update.notes}</p>}
      <div className="form-actions">
        {update.mode === 'desktop' && update.install ? (
          <Button disabled={installing} onClick={() => void handleInstall()}>
            <Download size={17} aria-hidden="true" />
            {installing ? (progress !== null ? `Mengunduh ${progress}%…` : 'Memasang…') : 'Perbarui & mulai ulang'}
          </Button>
        ) : update.downloadUrl ? (
          <Button onClick={() => void openUpdateDownloadUrl(update.downloadUrl!).catch(() => setError('Tautan unduhan belum bisa dibuka.'))}>
            <Download size={17} aria-hidden="true" />Unduh pembaruan
          </Button>
        ) : null}
      </div>
    </div>}
    {canBroadcast && <div className="settings-row">
      <span><strong>Siarkan rilis ke Android</strong></span>
      <Button variant="secondary" disabled={broadcasting} onClick={() => void handleBroadcastRelease()}>
        <Megaphone size={16} aria-hidden="true" />
        {broadcasting ? 'Mengirim…' : 'Kirim pengumuman pembaruan'}
      </Button>
    </div>}
  </Section>
}

function McpSection({ notify }: { notify: (message: string) => void }) {
  const [tab, setTab] = useState<'http' | 'stdio'>('http')
  const [tokenBusy, setTokenBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const endpointUrl = getMcpEndpointUrl(supabaseUrl)
  const snippet = tab === 'http'
    ? buildRemoteHttpMcpConfig(endpointUrl)
    : buildLocalStdioMcpConfig(supabaseUrl ?? '')

  async function copyText(value: string, successMessage: string) {
    setError('')
    setStatus('')
    try {
      await navigator.clipboard.writeText(value)
      setStatus(successMessage)
      notify(successMessage)
    } catch {
      setError('Gagal menyalin ke clipboard. Salin teks secara manual.')
    }
  }

  async function copySessionToken() {
    if (!supabase) {
      setError('Layanan akun belum tersedia.')
      return
    }
    setTokenBusy(true)
    setError('')
    setStatus('')
    try {
      const { data, error: sessionError } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (sessionError || !token) {
        setError('Sesi aktif tidak ditemukan. Masuk ulang untuk mendapatkan token.')
        return
      }
      await navigator.clipboard.writeText(token)
      setStatus('Token sesi tersalin')
      notify('Token sesi tersalin')
    } catch {
      setError('Token sesi gagal disalin ke clipboard.')
    } finally {
      setTokenBusy(false)
    }
  }

  return <Section id="mcp-integration" title="Integrasi AI (MCP)" icon={<Plug size={19} />}>
    <p>Sambungkan Absenta ke asisten AI untuk memeriksa kalender, sisa cuti, antrean persetujuan, serta pratinjau, pengajuan, dan pembatalan cuti pribadi sesuai hak akses akun.</p>
    {endpointUrl ? <>
      <div className="mcp-endpoint">
        <label htmlFor="mcp-endpoint-url" className="field-caption">URL endpoint Remote MCP</label>
        <div className="mcp-endpoint-row">
          <input id="mcp-endpoint-url" type="text" readOnly value={endpointUrl} />
          <Button variant="secondary" onClick={() => void copyText(endpointUrl, 'URL endpoint MCP tersalin.')}>
            <Copy size={16} aria-hidden="true" />Salin URL
          </Button>
        </div>
      </div>
      <div className="mcp-tabs" role="tablist" aria-label="Mode koneksi MCP">
        <button id="mcp-tab-http" type="button" role="tab" aria-selected={tab === 'http'} aria-controls="mcp-panel-config"
          className="mcp-tab" onClick={() => { setTab('http'); setStatus(''); setError('') }}>
          Remote HTTP
        </button>
        <button id="mcp-tab-stdio" type="button" role="tab" aria-selected={tab === 'stdio'} aria-controls="mcp-panel-config"
          className="mcp-tab" onClick={() => { setTab('stdio'); setStatus(''); setError('') }}>
          Lokal stdio
        </button>
      </div>
      <div id="mcp-panel-config" role="tabpanel" aria-labelledby={tab === 'http' ? 'mcp-tab-http' : 'mcp-tab-stdio'} className="mcp-panel">
        <pre className="mcp-code"><code>{snippet}</code></pre>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => void copyText(snippet, 'Konfigurasi MCP tersalin.')}>
            <Copy size={16} aria-hidden="true" />Salin konfigurasi
          </Button>
          <Button variant="secondary" disabled={tokenBusy} onClick={() => void copySessionToken()}>
            <KeyRound size={16} aria-hidden="true" />{tokenBusy ? 'Menyalin…' : 'Salin token sesi'}
          </Button>
        </div>
      </div>
      <p className="mcp-warning">Jangan bagikan token sesi kepada orang lain.</p>
      {status && <p className="mcp-status" role="status">{status}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </> : <p className="field-error" role="alert">URL layanan belum dikonfigurasi pada build ini.</p>}
  </Section>
}

export function Settings({ theme, setTheme, profile, device, signOut, notify, onPreferences, updateInfo, onUpdateFound }: {
  theme: Theme
  setTheme: (theme: Theme) => void
  profile: Profile | null
  device: string | null
  signOut: () => Promise<void>
  notify: (message: string) => void
  onPreferences: (preferences: Preferences) => void
  updateInfo: UpdateInfo | null
  onUpdateFound: (info: UpdateInfo | null) => void
}) {
  const preferences = profile?.notification_preferences
  const [notificationBusy, setNotificationBusy] = useState(false)
  const [notificationError, setNotificationError] = useState('')
  const [dialog, setDialog] = useState<'password' | 'email'>()
  const [emailStatus, setEmailStatus] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)

  async function setChannel(key: keyof Preferences, enabled: boolean) {
    if (!preferences) return
    const next = { ...preferences, [key]: enabled }
    setNotificationBusy(true)
    setNotificationError('')
    const { data, error } = await supabase!.rpc('fn_set_notifications', {
      p_inapp: next.inapp, p_windows: next.windows, p_android: next.android,
    })
    setNotificationBusy(false)
    if (error || !data) setNotificationError('Preferensi belum tersimpan. Coba lagi.')
    else {
      onPreferences(data)
      notify('Preferensi notifikasi disimpan.')
    }
  }

  async function changePassword(password: string, current: string) {
    const { error } = await supabase!.auth.updateUser({ password, current_password: current })
    if (!error) return
    if (error.code === 'same_password') throw new Error('Gunakan kata sandi yang berbeda dari sebelumnya.')
    if (error.code === 'invalid_credentials') throw new Error('Kata sandi saat ini tidak cocok.')
    throw new Error('Kata sandi belum tersimpan. Coba lagi.')
  }

  async function changeEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email')).trim()
    const validation = emailError(email)
    if (validation) { setEmailStatus(validation); return }
    setEmailBusy(true)
    setEmailStatus('')
    const { error } = await supabase!.auth.updateUser({ email })
    setEmailBusy(false)
    if (error) {
      setEmailStatus('Email belum bisa diperbarui. Periksa alamat dan coba lagi.')
      return
    }
    setDialog(undefined)
    notify('Periksa kotak masuk untuk mengonfirmasi perubahan email.')
  }

  return (
    <main id="main" className="settings-shell" tabIndex={-1}>
      <div className="settings-heading">
        <a className="back-link" href={profile ? '#/profil' : '#/'}><ChevronLeft size={18} aria-hidden="true" />{profile ? 'Profil' : 'Beranda'}</a>
        <h1>Pengaturan</h1>
      </div>
      <div className="settings-stack">
        <Section id="appearance" title="Tampilan" icon={<Monitor size={19} />}>
          <ThemeToggle value={theme} onChange={setTheme} />
        </Section>
        <UpdateSection initialUpdate={updateInfo} onUpdateFound={onUpdateFound} canBroadcast={!!profile && canManageAdministration(profile)} />
        {profile && device && <>
          <div className="settings-grid">
            <Section id="security" title="Keamanan" icon={<LockKeyhole size={19} />}>
              <div className="settings-row">
                <strong>Email OTP</strong>
                <Button variant="secondary" onClick={() => { setEmailStatus(''); setDialog('email') }}>Ubah email</Button>
              </div>
              <div className="settings-row">
                <strong>Kata sandi</strong>
                <Button variant="secondary" onClick={() => setDialog('password')}>Ubah sandi</Button>
              </div>
            </Section>
            <DeviceSection current={device} signOut={signOut} notify={notify} />
          </div>
          <Section id="notifications" title="Notifikasi" icon={<Bell size={19} />}>
            {channels.map(({ key, label }) => <label key={key} className="settings-row notification-row">
              <strong>{label}</strong><span className="switch">
                <input type="checkbox" role="switch" checked={preferences?.[key] ?? true} disabled={notificationBusy}
                  onChange={event => void setChannel(key, event.target.checked)} />
                <span className="switch-track" aria-hidden="true" />
              </span>
            </label>)}
            {notificationError && <p className="field-error" role="alert">{notificationError}</p>}
          </Section>
          <McpSection notify={notify} />
          {canManageAdministration(profile) && <AppSettings notify={notify} />}
          <div><Button variant="secondary" onClick={signOut}><LogOut size={17} aria-hidden="true" />Keluar</Button></div>
        </>}
      </div>
      {dialog === 'password' && <Modal title="Ubah kata sandi" onClose={() => setDialog(undefined)}>
        <PasswordForm requireCurrent save={changePassword} onSaved={() => { setDialog(undefined); notify('Kata sandi diperbarui.') }} />
      </Modal>}
      {dialog === 'email' && <Modal title="Ubah email OTP" onClose={() => { if (!emailBusy) setDialog(undefined) }}>
        <form className="account-form" onSubmit={changeEmail} noValidate>
          <InputField name="email" label="Email baru" type="email" required autoComplete="email" maxLength={254} error={emailStatus} />
          <Button type="submit" disabled={emailBusy}>{emailBusy ? 'Mengirim…' : 'Kirim konfirmasi'}</Button>
        </form>
      </Modal>}
    </main>
  )
}
