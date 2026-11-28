import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ApiError, describeError } from '../api/errors'
import type { EventFields, EventRow } from '../api/types'
import {
  fieldFromServerMessage,
  toEventFields,
  validateEventForm,
  type EventFormErrors,
  type EventFormValues,
} from '../domain/eventForm'
import { timeZoneOptions } from '../domain/timeZones'
import { FormField } from './FormField'
import { SelectField } from './SelectField'

interface Props {
  initial: EventFormValues
  submitLabel: string
  busyLabel: string
  onSubmit: (fields: EventFields) => Promise<void>
  // Where Cancel goes: a page (creating) or just closing the form (editing in place).
  cancelTo?: string
  onCancel?: () => void
  // Editing: the saved event. An event that has already started may keep its start time.
  original?: EventRow
}

// Create and edit share this form. It checks the fields first (the same limits
// as the server), and when the server still objects it shows the complaint
// beside the field it is about.
export function EventForm({ initial, submitLabel, busyLabel, onSubmit, cancelTo, onCancel, original }: Props) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<EventFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Offsets shown beside each zone are the ones in force on the event's date (daylight saving moves them).
  const [openedAt] = useState(() => new Date()) // fixed once, so rendering stays pure
  const day = values.startsAt.slice(0, 10)
  const zoneOptions = useMemo(() => {
    const list = timeZoneOptions(day ? new Date(`${day}T12:00:00Z`) : openedAt)
    // A zone saved by another client may not be in the browser's list; keep it selectable.
    return list.some((o) => o.value === values.timeZone) ? list : [...list, { value: values.timeZone, label: values.timeZone }]
  }, [day, openedAt, values.timeZone])

  const set = (field: keyof EventFormValues) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = validateEventForm(values, { original })
    setErrors(found)
    setFormError(null)
    if (Object.keys(found).length > 0) return

    setBusy(true)
    try {
      await onSubmit(toEventFields(values))
    } catch (error) {
      const field = error instanceof ApiError && error.code === 'BAD_REQUEST' ? fieldFromServerMessage(error.message) : null
      if (field) setErrors({ [field]: (error as ApiError).message })
      else setFormError(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      <FormField label="Title" type="text" value={values.title} error={errors.title} onChange={set('title')} />
      <FormField
        label="Starts"
        type="datetime-local"
        value={values.startsAt}
        error={errors.startsAt}
        onChange={set('startsAt')}
      />
      <SelectField
        label="Time zone"
        options={zoneOptions}
        value={values.timeZone}
        error={errors.timeZone}
        hint={`${original ? '' : 'We guessed this from your device. '}Everyone who gets an invite also sees the time in their own time zone.`}
        onChange={set('timeZone')}
      />
      <FormField label="Location" type="text" value={values.location} error={errors.location} onChange={set('location')} />
      <FormField
        label="Description"
        multiline
        rows={4}
        value={values.description}
        error={errors.description}
        onChange={set('description')}
      />
      <FormField
        label="Capacity"
        type="text"
        inputMode="numeric"
        hint="Leave blank for no limit."
        value={values.capacity}
        error={errors.capacity}
        onChange={set('capacity')}
      />
      {formError && (
        <p role="alert" className="error-note">
          {formError}
        </p>
      )}
      <div className="form__actions">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? busyLabel : submitLabel}
        </button>
        {cancelTo ? (
          <Link to={cancelTo} className="button button--quiet">
            Cancel
          </Link>
        ) : (
          <button type="button" className="button button--quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
