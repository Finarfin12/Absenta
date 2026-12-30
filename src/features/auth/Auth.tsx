import { useRef, useState, type FormEvent } from 'react'
import { ChevronLeft, KeyRound, LogIn } from 'lucide-react'
import { Button, Card, InputField } from '../../components/ui'
import { publicAction, recoveryClient, supabase } from '../../lib/account'
import { emailError, passwordErrors } from '../../lib/validation'

export function PasswordForm({ requireCurrent = false, save, onSaved }: {
  requireCurrent?: boolean
  save: (password: string, current: string) => Promise<void>
  onSaved: () => void
}) {
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const current = String(data.get('current') ?? '')
    const password = String(data.get('password'))
    const confirmation = String(data.get('confirmation'))
    const next = { ...passwordErrors(password, confirmation), current: requireCurrent && !current ? 'Masukkan kata sandi saat ini.' : undefined }
    setErrors(next)
    if (Object.values(next).some(Boolean)) {
      event.currentTarget.querySelector<HTMLInputElement>(
        next.current ? '[name=current]' : next.password ? '[name=password]' : '[name=confirmation]',
      )?.focus()
      return
    }
    setBusy(true)
    try {
      await save(password, current)
      onSaved()
    } catch (error) {
      setErrors(requireCurrent && (error as Error).message === 'Kata sandi saat ini tidak cocok.'
        ? { current: (error as Error).message } : { password: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="account-form" onSubmit={submit} noValidate>
      {requireCurrent && <InputField name="current" label="Kata sandi saat ini" type="password"
        required autoComplete="current-password" maxLength={256} error={errors.current} />}
      <InputField name="password" label="Kata sandi baru" type="password" required autoComplete="new-password"
        maxLength={256} error={errors.password} />
      <InputField name="confirmation" label="Ulangi kata sandi baru" type="password" required
        autoComplete="new-password" maxLength={256} error={errors.confirmation} />
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan kata sandi'}</Button>
    </form>
  )
}

export function Login({ onLogin, recovered }: { onLogin: () => void; recovered: boolean }) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const employeeCode = String(data.get('employeeCode')).trim()
    const password = String(data.get('password'))
    const next = { employeeCode: employeeCode ? '' : 'Masukkan ID karyawan.', password: password ? '' : 'Masukkan kata sandi.' }
    setErrors(next)
    if (next.employeeCode || next.password) {
      event.currentTarget.querySelector<HTMLInputElement>(next.employeeCode ? '[name=employeeCode]' : '[name=password]')?.focus()
      return
    }
    setBusy(true)
    try {
      const { session } = await publicAction<{ session: { access_token: string; refresh_token: string } }>('login', { employeeCode, password })
      const response = await supabase?.auth.setSession(session)
      if (!response?.data.session || response.error) throw new Error('Sesi belum bisa dimulai. Coba lagi.')
      onLogin()
    } catch (error) {
      setErrors({ password: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return <main id="main" className="home-shell" tabIndex={-1}>
    <Card className="home-card" aria-labelledby="login-title">
      <div className="home-intro"><LogIn className="account-icon" aria-hidden="true" size={28} />
        <h1 id="login-title">Masuk</h1>
      </div>
      {recovered && <p className="success-message" role="status">Kata sandi baru tersimpan. Silakan masuk.</p>}
      <form className="home-form" onSubmit={submit} noValidate>
        <InputField name="employeeCode" label="ID karyawan" required autoComplete="username" maxLength={80} error={errors.employeeCode} />
        <InputField name="password" label="Kata sandi" type="password" required autoComplete="current-password"
          maxLength={256} error={errors.password} />
        <a className="back-link" href="#/lupa-kata-sandi">Lupa kata sandi?</a>
        <Button type="submit" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</Button>
      </form>
    </Card>
  </main>
}

export function Recovery({ onDone }: { onDone: () => void }) {
  const [stage, setStage] = useState<'request' | 'verify' | 'password'>('request')
  const [identity, setIdentity] = useState({ employeeCode: '', email: '' })
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [busy, setBusy] = useState(false)
  const client = useRef<ReturnType<typeof recoveryClient> | null>(null)

  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const employeeCode = String(data.get('employeeCode')).trim()
    const email = String(data.get('email')).trim()
    const next = { employeeCode: employeeCode ? undefined : 'Masukkan ID karyawan.', email: emailError(email) }
    setErrors(next)
    if (next.employeeCode || next.email) return
    setBusy(true)
    try {
      await publicAction('recover', { employeeCode, email })
      setIdentity({ employeeCode, email })
      setStage('verify')
    } catch (error) {
      setErrors({ email: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const token = String(new FormData(event.currentTarget).get('otp')).trim()
    if (!/^\d{6,10}$/.test(token)) {
      setErrors({ otp: 'Masukkan kode dari email.' })
      return
    }
    setBusy(true)
    try {
      client.current ??= recoveryClient()
      const { error, data } = await client.current.auth.verifyOtp({ email: identity.email, token, type: 'recovery' })
      if (error || !data.session) throw new Error('Kode salah atau kedaluwarsa. Coba lagi atau minta kode baru.')
      setStage('password')
    } catch (error) {
      setErrors({ otp: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function save(password: string) {
    if (!client.current) throw new Error('Sesi pemulihan berakhir. Minta kode baru.')
    const { error } = await client.current.auth.updateUser({ password })
    if (error) throw new Error(error.code === 'same_password'
      ? 'Gunakan kata sandi yang berbeda dari sebelumnya.' : 'Kata sandi belum tersimpan. Coba lagi.')
    await client.current.auth.signOut({ scope: 'global' })
  }

  return <main id="main" className="home-shell" tabIndex={-1}>
    <Card className="home-card" aria-labelledby="recovery-title">
      <a href="#/masuk" className="back-link"><ChevronLeft size={18} aria-hidden="true" />Masuk</a>
      <div className="home-intro"><KeyRound className="account-icon" aria-hidden="true" size={28} />
        <h1 id="recovery-title">{stage === 'password' ? 'Buat kata sandi baru' : 'Lupa kata sandi'}</h1>
        {stage === 'verify' && <p>Jika data cocok, kode dikirim ke email terdaftar.</p>}
      </div>
      {stage === 'request' && <form className="home-form" onSubmit={request} noValidate>
        <InputField name="employeeCode" label="ID karyawan" required autoComplete="username" maxLength={80}
          defaultValue={identity.employeeCode} error={errors.employeeCode} />
        <InputField name="email" label="Email terdaftar" type="email" required autoComplete="email"
          defaultValue={identity.email} maxLength={254} error={errors.email} />
        <Button type="submit" disabled={busy}>{busy ? 'Mengirim…' : 'Kirim kode'}</Button>
      </form>}
      {stage === 'verify' && <form className="home-form" onSubmit={verify} noValidate>
        <InputField name="otp" label="Kode pemulihan" required autoComplete="one-time-code" inputMode="numeric"
          maxLength={10} error={errors.otp} />
        <Button type="submit" disabled={busy}>{busy ? 'Memeriksa…' : 'Verifikasi kode'}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => { setErrors({}); setStage('request') }}>Minta kode baru</Button>
      </form>}
      {stage === 'password' && <PasswordForm save={save} onSaved={onDone} />}
    </Card>
  </main>
}
