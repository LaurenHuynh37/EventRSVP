import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'

type Shared = { label: string; error?: string; hint?: string }
type InputProps = Shared & { multiline?: false } & Omit<InputHTMLAttributes<HTMLInputElement>, 'id'>
type TextareaProps = Shared & { multiline: true } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'>

// A labelled field. The error and hint are tied to the input, so a screen
// reader announces them with it, and aria-invalid marks a field that needs fixing.
export function FormField(props: InputProps | TextareaProps) {
  const id = useId()
  const { label, error, hint, multiline, ...rest } = props
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined
  const shared = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea {...shared} {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)} />
      ) : (
        <input {...shared} {...(rest as InputHTMLAttributes<HTMLInputElement>)} />
      )}
      {hint && (
        <p id={`${id}-hint`} className="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field__error">
          {error}
        </p>
      )}
    </div>
  )
}
