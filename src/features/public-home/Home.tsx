import { useState, type FormEvent } from 'react'
import { IdCard, LockKeyhole, Search, UserRound } from 'lucide-react'
import { CalendarIllustration } from '../../app/Brand'
import { Button, Card, InputField } from '../../components/ui'
import { publicAction, type Balance } from '../../lib/account'

const labels = { quota: 'Kuota', used: 'Terpakai', pending: 'Menunggu', available: 'Sisa tersedia' } as const
const number = new Intl.NumberFormat('id-ID')

export function Home() {
  const [identity, setIdentity] = useState({ name: '', employeeCode: '' })
  const [challenge, setChallenge] = useState('')
  const [balance, setBalance] = useState<Balance>()
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState({ name: '', employeeCode: '', form: '' })
  const [busy, setBusy] = useState(false)
  const [resent, setResent] = useState(false)

  async function start(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const name = identity.name.trim() ? '' : 'Masukkan nama lengkap.'
    const employeeCode = identity.employeeCode.trim() ? '' : 'Masukkan ID karyawan.'
    setErrors({ name, employeeCode, form: '' })
    setResent(false)
    if (name || employeeCode) {
      event?.currentTarget.querySelector<HTMLInputElement>(name ? '[name=name]' : '[name=employeeCode]')?.focus()
      return
    }
    setBusy(true)
    try {
      const result = await publicAction<{ balance?: Balance; challenge?: string }>('start', identity)
      if (result.balance) setBalance(result.balance)
      if (result.challenge) {
        setChallenge(result.challenge)
        setCode('')
        setResent(!event)
      }
    } catch (error) {
      setErrors({ name: '', employeeCode: '', form: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setResent(false)
    if (!/^\d{6}$/.test(code)) {
      setErrors({ name: '', employeeCode: '', form: 'Masukkan kode 6 digit.' })
      event.currentTarget.querySelector('input')?.focus()
      return
    }
    setErrors({ name: '', employeeCode: '', form: '' })
    setBusy(true)
    try {
      const result = await publicAction<{ balance: Balance }>('verify', { challenge, code })
      setBalance(result.balance)
      setCode('')
      setChallenge('')
    } catch (error) {
      setErrors({ name: '', employeeCode: '', form: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setBalance(undefined)
    setChallenge('')
    setCode('')
    setResent(false)
    setIdentity({ name: '', employeeCode: '' })
    setErrors({ name: '', employeeCode: '', form: '' })
  }

  return (
    <main id="main" className="home-shell" tabIndex={-1}>
      <Card className="home-card" aria-labelledby="home-title">
        <div className="home-intro">
          <CalendarIllustration />
          <h1 id="home-title">{balance ? 'Cuti Tahunan' : challenge ? 'Verifikasi kode' : 'Cek sisa cuti'}</h1>
          {!balance && <p>{challenge ? 'Masukkan kode 6 digit yang dikirim ke email terdaftar.' : 'Masukkan nama dan ID karyawan yang terdaftar.'}</p>}
        </div>
        {balance ? (
          <div className="home-form">
            <dl className="balance-grid">
              {Object.entries(labels).map(([key, label]) => <div key={key}><dt>{label}</dt>
                <dd>{number.format(balance[key as keyof Balance])} hari</dd></div>)}
            </dl>
            <Button variant="secondary" onClick={reset}>Cek saldo lain</Button>
          </div>
        ) : challenge ? (
          <form className="home-form" noValidate onSubmit={verify}>
            <InputField label="Kode verifikasi" name="otp" required autoComplete="one-time-code" inputMode="numeric"
              maxLength={6} value={code} error={errors.form} onChange={event => {
                setCode(event.target.value)
                setErrors({ ...errors, form: '' })
              }} />
            {resent && <p role="status">Kode baru dikirim.</p>}
            <Button type="submit" disabled={busy}>{busy ? 'Memproses…' : 'Verifikasi kode'}</Button>
            <div className="form-actions">
              <Button variant="secondary" disabled={busy} onClick={reset}>Kembali</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void start()}>Kirim ulang kode</Button>
            </div>
          </form>
        ) : (
          <form className="home-form" noValidate onSubmit={start}>
            <InputField name="name" label="Nama lengkap" required autoComplete="name" maxLength={200}
              icon={<UserRound size={18} />} value={identity.name} error={errors.name} onChange={event => {
                setIdentity({ ...identity, name: event.target.value })
                setErrors({ ...errors, name: '', form: '' })
              }} />
            <InputField name="employeeCode" label="ID karyawan" required autoComplete="off" maxLength={80}
              icon={<IdCard size={18} />} value={identity.employeeCode} error={errors.employeeCode || errors.form} onChange={event => {
                setIdentity({ ...identity, employeeCode: event.target.value })
                setErrors({ ...errors, employeeCode: '', form: '' })
              }} />
            <Button type="submit" disabled={busy} className="submit-button">
              <Search size={18} aria-hidden="true" />{busy ? 'Memeriksa…' : 'Cek sisa cuti'}
            </Button>
          </form>
        )}
        <p className="privacy-note"><LockKeyhole size={15} aria-hidden="true" />Saldo Anda bersifat pribadi.</p>
      </Card>
    </main>
  )
}
