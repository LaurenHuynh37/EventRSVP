// The create/edit event form: what the person typed, whether it is acceptable,
// and the request body it becomes. The limits match the server's, so most
// mistakes are caught before a request is sent (the server still has the last word).

import type { EventFields, EventRow } from '../api/types'
import { browserTimeZone, isKnownTimeZone, isoToZonedInput, zonedTimeToIso } from './timeZones'

export interface EventFormValues {
  title: string
  startsAt: string // a datetime-local value: a wall-clock time, read in `timeZone`
  timeZone: string // an IANA name such as "Europe/Helsinki"
  location: string
  description: string
  capacity: string // text: blank means no limit
}

export type EventFormErrors = Partial<Record<keyof EventFormValues, string>>

export const MAX_TITLE = 200
export const MAX_LOCATION = 200
export const MAX_DESCRIPTION = 10000

// The zone starts as a guess from the device. The form SHOWS it and lets the host change it.
export function emptyEventForm(): EventFormValues {
  return { title: '', startsAt: '', timeZone: browserTimeZone(), location: '', description: '', capacity: '' }
}

// The edit form, filled from a saved event: the start shown as the wall clock in the event's own zone.
export function eventToForm(event: EventRow): EventFormValues {
  const timeZone = event.timeZone ?? browserTimeZone()
  return {
    title: event.title,
    startsAt: isoToZonedInput(event.startsAt, timeZone),
    timeZone,
    location: event.location,
    description: event.description,
    capacity: event.capacity === null ? '' : String(event.capacity),
  }
}

interface ValidateOptions {
  now?: Date
  // When editing: the saved event. An event that has already started may keep its start.
  original?: { startsAt: string }
}

export function validateEventForm(values: EventFormValues, { now = new Date(), original }: ValidateOptions = {}): EventFormErrors {
  const errors: EventFormErrors = {}
  if (!values.title.trim()) errors.title = 'Add a title.'
  else if (values.title.trim().length > MAX_TITLE) errors.title = `Keep the title to ${MAX_TITLE} characters or fewer.`

  if (!isKnownTimeZone(values.timeZone)) errors.timeZone = 'Choose a time zone.'

  const start = zonedTimeToIso(values.startsAt, values.timeZone)
  if (!errors.timeZone) {
    if (!start.ok && start.reason === 'missing') {
      errors.startsAt = `That time doesn't exist in ${values.timeZone.replaceAll('_', ' ')}: the clocks skip forward then. Pick another time.`
    } else if (!start.ok) {
      errors.startsAt = 'Choose when it starts.'
    } else {
      const ms = Date.parse(start.iso)
      const unchanged = original !== undefined && Date.parse(original.startsAt) === ms
      if (ms <= now.getTime() && !unchanged) errors.startsAt = 'Choose a time in the future.'
    }
  } else if (!start.ok && values.startsAt === '') {
    errors.startsAt = 'Choose when it starts.'
  }

  if (values.location.length > MAX_LOCATION) errors.location = `Keep the location to ${MAX_LOCATION} characters or fewer.`
  if (values.description.length > MAX_DESCRIPTION) {
    errors.description = `Keep the description to ${MAX_DESCRIPTION} characters or fewer.`
  }

  const capacity = values.capacity.trim()
  if (capacity !== '' && !/^[1-9]\d*$/.test(capacity)) {
    errors.capacity = 'Use a whole number of 1 or more, or leave it blank for no limit.'
  }
  return errors
}

// Call only once validateEventForm returned no errors.
export function toEventFields(values: EventFormValues): EventFields {
  const start = zonedTimeToIso(values.startsAt, values.timeZone)
  const capacity = values.capacity.trim()
  return {
    title: values.title.trim(),
    startsAt: start.ok ? start.iso : '',
    timeZone: values.timeZone,
    location: values.location,
    description: values.description,
    capacity: capacity === '' ? null : Number(capacity),
  }
}

const FIELDS = ['title', 'startsAt', 'timeZone', 'description', 'location', 'capacity'] as const

// The server starts a field complaint with the field's name ("capacity must be
// ..."), which lets the form show it beside the right input.
export function fieldFromServerMessage(message: string): keyof EventFormValues | null {
  const firstWord = message.split(/\s/)[0]
  return FIELDS.find((field) => field === firstWord) ?? null
}

