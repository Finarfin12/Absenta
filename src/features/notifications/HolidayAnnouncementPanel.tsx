import { useEffect, useState, type FormEvent } from 'react'
import { Megaphone, Send } from 'lucide-react'
import { Button, Card, InputField } from '../../components/ui'
import { supabase } from '../../lib/account'

type UnitOption = { id: string; name: string }
type BroadcastResult = {
  notified_employees: number
  push_eligible: number
  push_sent: number
  push_failed: number
}

export function HolidayAnnouncementPanel({
  units: initialUnits,
  onSent,
}: {
  units?: UnitOption[]
  onSent?: (summary: string) => void
}) {
  const [units, setUnits] = useState<UnitOption[]>(initialUnits ?? [])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [unitId, setUnitId] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<{ title?: string; body?: string; form?: string }>({})
  const [summary, setSummary] = useState('')

  useEffect(() => {
    if (initialUnits) {
      setUnits(initialUnits)
      return
    }
    if (!supabase) return
    let active = true
    supabase
      .from('business_units')
      .select('id,name')
      .eq('is_active', true)
      .order('name')
      .then(({ data }) => {
        if (active && data) setUnits(data as UnitOption[])
      })
    return () => { active = false }
  }, [initialUnits])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const trimmedTitle = title.trim()
    const trimmedBody = body.trim()
    const nextErrors: { title?: string; body?: string; form?: string } = {}
    if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
      nextErrors.title = 'Isi judul 3 sampai 120 karakter.'
    }
    if (trimmedBody.length < 5 || trimmedBody.length > 500) {
      nextErrors.body = 'Isi pesan 5 sampai 500 karakter.'
    }
    setErrors(nextErrors)
    setSummary('')
    if (Object.keys(nextErrors).length > 0) return

    if (!supabase) {
      setErrors({ form: 'Layanan pengumuman belum tersedia.' })
      return
    }

    setBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke<BroadcastResult>('broadcast-announcement', {
        body: {
          title: trimmedTitle,
          body: trimmedBody,
          business_unit_id: unitId || null,
        },
      })
      if (error || !data) {
        const message = (error as { message?: string } | null)?.message
        setErrors({ form: message || 'Pengumuman belum bisa dikirim. Coba lagi.' })
        return
      }
      const message = data.push_eligible > 0
        ? `Terkirim ke ${data.notified_employees} karyawan dan ${data.push_sent} dari ${data.push_eligible} perangkat HP Android.`
        : `Terkirim ke ${data.notified_employees} karyawan di Pusat Notifikasi.`
      setSummary(message)
      setTitle('')
      setBody('')
      setUnitId('')
      onSent?.(message)
    } catch {
      setErrors({ form: 'Pengumuman belum bisa dikirim. Periksa koneksi dan coba lagi.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="announcement-card" aria-labelledby="holiday-announcement-title">
      <div className="announcement-header">
        <Megaphone size={19} aria-hidden="true" />
        <h2 id="holiday-announcement-title">Kirim Pengumuman Libur</h2>
      </div>
      <form className="account-form" onSubmit={event => void handleSubmit(event)} noValidate>
        <InputField
          name="announcement-title"
          label="Judul"
          required
          maxLength={120}
          placeholder="Pengumuman jadwal cuti bersama"
          value={title}
          error={errors.title}
          onChange={event => {
            setTitle(event.target.value)
            setErrors(prev => ({ ...prev, title: undefined, form: undefined }))
          }}
        />
        <div className="field">
          <label htmlFor="announcement-body">
            Pesan <span className="required" aria-hidden="true">*</span>
          </label>
          <textarea
            id="announcement-body"
            rows={3}
            maxLength={500}
            required
            placeholder="Tulis rincian tanggal dan ketentuan libur untuk karyawan."
            value={body}
            aria-invalid={errors.body ? true : undefined}
            aria-describedby={errors.body ? 'announcement-body-error' : undefined}
            onChange={event => {
              setBody(event.target.value)
              setErrors(prev => ({ ...prev, body: undefined, form: undefined }))
            }}
          />
          {errors.body && <p className="field-error" id="announcement-body-error">{errors.body}</p>}
        </div>
        <div className="field">
          <label htmlFor="announcement-target">Tujuan</label>
          <select
            id="announcement-target"
            value={unitId}
            disabled={busy}
            onChange={event => setUnitId(event.target.value)}
          >
            <option value="">Semua karyawan</option>
            {units.map(unit => (
              <option key={unit.id} value={unit.id}>{unit.name}</option>
            ))}
          </select>
        </div>
        {errors.form && <p className="field-error" role="alert">{errors.form}</p>}
        {summary && <p className="announcement-status" role="status">{summary}</p>}
        <div className="form-actions">
          <Button type="submit" disabled={busy}>
            <Send size={16} aria-hidden="true" />
            {busy ? 'Mengirim…' : 'Kirim pengumuman'}
          </Button>
        </div>
      </form>
    </Card>
  )
}
