import { createContext, useContext, useId, useRef, useState, type ComponentProps, type FormEvent } from 'react'
import { TextArea } from '../leave/shared'
import { Button, InputField } from '../../components/ui'

const FormErrors = createContext<Record<string, string>>({})

export function FormInput(props: ComponentProps<typeof InputField>) {
  const errors = useContext(FormErrors)
  return <InputField {...props} error={errors[props.name ?? '']} />
}

export function FormTextArea(props: ComponentProps<typeof TextArea>) {
  const errors = useContext(FormErrors)
  return <TextArea {...props} error={errors[props.name ?? '']} />
}

export function SelectField({ label, required, ...props }: ComponentProps<'select'> & { label: string; error?: string }) {
  const id = useId()
  const error = useContext(FormErrors)[props.name ?? '']
  return <div className="field">
    <label htmlFor={id}>{label}{required && <span className="required" aria-hidden="true"> *</span>}</label>
    <select {...props} id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-error' : undefined} />
    {error && <p id={id + '-error'} className="field-error">{error}</p>}
  </div>
}

export function CheckField({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean }) {
  return <label className="review-check"><input type="checkbox" name={name} defaultChecked={defaultChecked} />{label}</label>
}

export const formValue = (data: FormData, key: string) => String(data.get(key) ?? '').trim()

export function useMutation() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<unknown>) {
    if (locked.current) return false
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (failure) {
      setError((failure as Error).message)
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function SaveForm({ children, save, onSaved, mutation, label = 'Simpan' }: {
  children: React.ReactNode; save: (data: FormData) => Promise<unknown>; onSaved: () => void
  mutation: ReturnType<typeof useMutation>; label?: string
}) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = [...form.querySelectorAll<HTMLInputElement>('[required], input[type="number"], input[type="email"]')]
    const invalid = fields.filter(field => !field.validity.valid || (field.required && !field.value.trim()))
    const nextErrors: Record<string, string> = Object.fromEntries(invalid.map(field => [field.name || field.id,
      !field.value.trim() ? 'Isi bagian ini.' : 'Periksa format isian.']))
    const values = new FormData(form)
    const start = formValue(values, 'start')
    const end = formValue(values, 'end')
    if (start && end && start > end) nextErrors.end = 'Tanggal selesai harus sama dengan atau setelah tanggal mulai.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      const first = invalid[0] ?? form.elements.namedItem('end')
      if (first instanceof HTMLElement) first.focus()
      return
    }
    if (await mutation.run(() => save(new FormData(form)))) onSaved()
  }
  return <form className="account-form review-form" autoComplete="off" noValidate onSubmit={submit}>
    <fieldset disabled={mutation.busy} className="review-fieldset">
      <FormErrors.Provider value={errors}>{children}</FormErrors.Provider>
      {mutation.error && <p className="field-error" role="alert">{mutation.error}</p>}
      <div className="form-actions"><Button type="submit">{mutation.busy ? 'Menyimpan…' : label}</Button></div>
    </fieldset>
  </form>
}
