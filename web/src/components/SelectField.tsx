import { useId, type SelectHTMLAttributes } from 'react'

type Props = {
  label: string
  options: { value: string; label: string }[]
  error?: string
  hint?: string
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'children'>

// A labelled drop-down, wired up like FormField: the hint and error are read out with it.
export function SelectField({ label, options, error, hint, ...select }: Props) {
  const id = useId()
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...select}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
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
