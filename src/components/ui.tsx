import { useEffect, useId, useRef, type ComponentProps, type ReactNode } from 'react'
import { Check, Monitor, Moon, Sun, X } from 'lucide-react'
import type { Theme } from '../app/theme'

export function Button({ variant = 'primary', className = '', ...props }: ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'icon'
}) {
  return <button type="button" className={['button', 'button-' + variant, className].join(' ')} {...props} />
}

export function Card({ className = '', ...props }: ComponentProps<'section'>) {
  return <section className={'card ' + className} {...props} />
}

export function InputField({ label, error, icon, id, required, className = '', ...props }: ComponentProps<'input'> & {
  label: string
  error?: string
  icon?: ReactNode
}) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  return (
    <div className={'field ' + className}>
      <label htmlFor={inputId}>{label}{required && <span className="required" aria-hidden="true"> *</span>}</label>
      <div className="input-wrap">
        {icon && <span className="input-icon" aria-hidden="true">{icon}</span>}
        <input {...props} id={inputId} required={required} aria-invalid={error ? true : undefined}
          aria-describedby={error ? inputId + '-error' : props['aria-describedby']} />
      </div>
      {error && <p id={inputId + '-error'} className="field-error">{error}</p>}
    </div>
  )
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => {
    const element = dialog.current
    const focusBefore = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (focusBefore instanceof HTMLElement) focusBefore.focus()
    }
  }, [])
  return (
    <dialog ref={dialog} className="modal" aria-labelledby={heading} onCancel={(event) => {
      event.preventDefault()
      onClose()
    }}>
      <header className="flex items-center justify-between gap-4">
        <h2 id={heading}>{title}</h2>
        <Button variant="icon" aria-label="Tutup dialog" onClick={onClose}><X size={20} /></Button>
      </header>
      {children}
    </dialog>
  )
}

export function Badge({ children, tone = 'accent' }: { children: ReactNode; tone?: 'accent' | 'success' | 'warning' }) {
  return <span className={'badge badge-' + tone}>{children}</span>
}

export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="toast" >
      <div role="status" className="flex items-center gap-3"><Check size={18} aria-hidden="true" />{message}</div>
      <Button variant="icon" aria-label="Tutup pemberitahuan" onClick={onDismiss}><X size={18} /></Button>
    </div>
  )
}

export function ThemeToggle({ value, onChange }: { value: Theme; onChange: (theme: Theme) => void }) {
  const choices = [
    { value: 'light', label: 'Terang', Icon: Sun },
    { value: 'dark', label: 'Gelap', Icon: Moon },
    { value: 'system', label: 'Ikuti sistem', Icon: Monitor },
  ] as const
  const name = useId()
  return (
    <fieldset className="theme-toggle">
      <legend className="sr-only">Tema warna</legend>
      {choices.map(({ value: choice, label, Icon }) => (
        <label key={choice} className="theme-option">
          <input type="radio" className="sr-only" name={name} checked={choice === value} onChange={() => onChange(choice)} />
          <span><Icon size={18} aria-hidden="true" />{label}</span>
        </label>
      ))}
    </fieldset>
  )
}
