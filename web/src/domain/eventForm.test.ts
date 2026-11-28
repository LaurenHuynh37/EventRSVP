import { describe, expect, it } from 'vitest'
import { eventRow } from '../test/fixtures'
import {
  emptyEventForm,
  eventToForm,
  fieldFromServerMessage,
  toEventFields,
  validateEventForm,
  type EventFormValues,
} from './eventForm'

const valid = (over: Partial<EventFormValues> = {}): EventFormValues => ({
  title: 'Launch party', startsAt: '2099-12-01T18:00', timeZone: 'UTC', location: 'HQ', description: 'Cake', capacity: '8', ...over,
})

// "Now" for the future-start rules: noon UTC on 1 June 2026.
const NOW = new Date('2026-06-01T12:00:00Z')
const check = (over: Partial<EventFormValues>, extra: Parameters<typeof validateEventForm>[1] = {}) =>
  validateEventForm(valid(over), { now: NOW, ...extra })

describe('validateEventForm', () => {
  it('accepts a complete form', () => {
    expect(validateEventForm(valid())).toEqual({})
  })

  it('requires a title and a start time', () => {
    const errors = validateEventForm(valid({ title: '   ', startsAt: '' }))
    expect(errors.title).toBe('Add a title.')
    expect(errors.startsAt).toBe('Choose when it starts.')
  })

  it('limits the title to 200 characters', () => {
    expect(validateEventForm(valid({ title: 'x'.repeat(201) })).title).toBe('Keep the title to 200 characters or fewer.')
    expect(validateEventForm(valid({ title: 'x'.repeat(200) })).title).toBeUndefined()
  })

  it('treats a blank capacity as no limit', () => {
    expect(validateEventForm(valid({ capacity: '' })).capacity).toBeUndefined()
    expect(validateEventForm(valid({ capacity: '  ' })).capacity).toBeUndefined()
  })

  it.each(['0', '-1', '1.5', 'many', '2 seats'])('rejects %s as a capacity', (capacity) => {
    expect(validateEventForm(valid({ capacity })).capacity).toBe('Use a whole number of 1 or more, or leave it blank for no limit.')
  })

  it('limits location and description like the server does', () => {
    expect(validateEventForm(valid({ location: 'x'.repeat(201) })).location).toBeTruthy()
    expect(validateEventForm(valid({ description: 'x'.repeat(10001) })).description).toBeTruthy()
  })
})

describe('the start must be in the future', () => {
  it('rejects an event in 1998', () => {
    expect(check({ startsAt: '1998-05-04T10:00' }).startsAt).toBe('Choose a time in the future.')
  })

  it('rejects right now, and a minute ago, but accepts a minute from now', () => {
    expect(check({ startsAt: '2026-06-01T12:00' }).startsAt).toBe('Choose a time in the future.')
    expect(check({ startsAt: '2026-06-01T11:59' }).startsAt).toBe('Choose a time in the future.')
    expect(check({ startsAt: '2026-06-01T12:01' }).startsAt).toBeUndefined()
  })

  it('judges the time in the CHOSEN zone, not the browser’s', () => {
    // 13:00 on 1 June is 04:00 UTC in Tokyo (already past) but 23:00 UTC in Honolulu (still to come).
    expect(check({ startsAt: '2026-06-01T13:00', timeZone: 'Asia/Tokyo' }).startsAt).toBe('Choose a time in the future.')
    expect(check({ startsAt: '2026-06-01T13:00', timeZone: 'Pacific/Honolulu' }).startsAt).toBeUndefined()
  })

  describe('when editing an event that has already started', () => {
    const original = { startsAt: '2026-02-01T00:00:00+00:00' } // before NOW

    it('lets you fix other fields while leaving the start alone', () => {
      expect(check({ startsAt: '2026-02-01T00:00' }, { original }).startsAt).toBeUndefined()
    })

    it('counts the same moment in another zone as unchanged', () => {
      expect(check({ startsAt: '2026-02-01T09:00', timeZone: 'Asia/Tokyo' }, { original }).startsAt).toBeUndefined()
    })

    it('still refuses to move it to a different past time', () => {
      expect(check({ startsAt: '2026-02-15T00:00' }, { original }).startsAt).toBe('Choose a time in the future.')
    })

    it('lets you move it to the future', () => {
      expect(check({ startsAt: '2026-09-01T00:00' }, { original }).startsAt).toBeUndefined()
    })
  })
})

describe('time zones', () => {
  it('requires a real zone', () => {
    expect(validateEventForm(valid({ timeZone: '' })).timeZone).toBe('Choose a time zone.')
    expect(validateEventForm(valid({ timeZone: 'Mars/Olympus_Mons' })).timeZone).toBe('Choose a time zone.')
  })

  it('explains a time that does not exist because the clocks skip forward', () => {
    const errors = check({ startsAt: '2027-03-14T02:30', timeZone: 'America/New_York' })
    expect(errors.startsAt).toBe("That time doesn't exist in America/New York: the clocks skip forward then. Pick another time.")
  })
})

describe('toEventFields', () => {
  it('builds the request body, reading the time in the chosen zone', () => {
    const fields = toEventFields(valid({ startsAt: '2099-12-01T18:00', timeZone: 'Asia/Tokyo' }))
    expect(fields.startsAt).toBe('2099-12-01T09:00:00.000Z')
    expect(fields.timeZone).toBe('Asia/Tokyo')
    expect(fields.capacity).toBe(8)
  })

  it('sends null for a blank capacity so editing can clear a limit', () => {
    expect(toEventFields(valid({ capacity: '' })).capacity).toBeNull()
  })

  it('trims the title', () => {
    expect(toEventFields(valid({ title: '  Party  ' })).title).toBe('Party')
  })
})

describe('eventToForm', () => {
  it('shows the start as the wall clock in the event’s own zone', () => {
    const form = eventToForm(eventRow({ startsAt: '2026-12-01T18:30:00+00:00', timeZone: 'Asia/Tokyo' }))
    expect(form.timeZone).toBe('Asia/Tokyo')
    expect(form.startsAt).toBe('2026-12-02T03:30')
  })

  it('uses the viewer’s zone for an old event with no zone saved', () => {
    const form = eventToForm(eventRow({ startsAt: '2026-12-01T18:30:00+00:00', timeZone: null }))
    expect(form.timeZone).toBe('UTC')
    expect(form.startsAt).toBe('2026-12-01T18:30')
  })

  it('fills the other fields, and shows no limit as blank', () => {
    expect(eventToForm(eventRow({ title: 'Party', location: 'HQ', description: 'Cake', capacity: 8 }))).toMatchObject({
      title: 'Party', location: 'HQ', description: 'Cake', capacity: '8',
    })
    expect(eventToForm(eventRow({ capacity: null })).capacity).toBe('')
  })

  it('round-trips without moving the event by a single minute', () => {
    for (const timeZone of ['Asia/Tokyo', 'America/New_York', 'Asia/Kolkata', null]) {
      const event = eventRow({ startsAt: '2099-12-01T18:30:00+00:00', timeZone })
      expect(toEventFields(eventToForm(event)).startsAt).toBe('2099-12-01T18:30:00.000Z')
    }
  })
})

describe('emptyEventForm', () => {
  it('starts blank, with no limit and the viewer’s own zone as the guess', () => {
    expect(emptyEventForm()).toEqual({ title: '', startsAt: '', timeZone: 'UTC', location: '', description: '', capacity: '' })
  })
})

describe('fieldFromServerMessage', () => {
  it('finds which field a server complaint is about, from its first word', () => {
    expect(fieldFromServerMessage('title must be 200 characters or fewer.')).toBe('title')
    expect(fieldFromServerMessage('startsAt must be in the future.')).toBe('startsAt')
    expect(fieldFromServerMessage('timeZone must be a valid time zone name, like Europe/London.')).toBe('timeZone')
    expect(fieldFromServerMessage('capacity must be a whole number of 1 or more, or null for no limit.')).toBe('capacity')
    expect(fieldFromServerMessage('description must be a string.')).toBe('description')
    expect(fieldFromServerMessage('location must be a string.')).toBe('location')
  })

  it('returns null for anything that is not about one field', () => {
    expect(fieldFromServerMessage("Can't set: hostId.")).toBeNull()
    expect(fieldFromServerMessage('Request body must be a JSON object.')).toBeNull()
  })
})
