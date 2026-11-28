import { describe, expect, it } from 'vitest'
import { dayParts, describeEventTime, formatEventTime } from './dates'

describe('formatEventTime', () => {
  it('shows the time in the viewer’s timezone and names that zone', () => {
    // 18:00 UTC is 10:00 in Los Angeles (PST) on 1 December.
    const text = formatEventTime('2026-12-01T18:00:00+00:00', { locale: 'en-US', timeZone: 'America/Los_Angeles' })
    expect(text).toMatch(/Dec/)
    expect(text).toMatch(/2026/)
    expect(text).toMatch(/10:00/)
    expect(text).toMatch(/PST/)
  })

  it('moves the clock time, not just the label, when the zone changes', () => {
    const tokyo = formatEventTime('2026-12-01T18:00:00+00:00', { locale: 'en-US', timeZone: 'Asia/Tokyo' })
    expect(tokyo).toMatch(/3:00/) // 18:00 UTC is 03:00 the next day in Tokyo
    expect(tokyo).toMatch(/\b2\b/) // ...so the day is the 2nd
  })

  it('returns the original text rather than "Invalid Date" for a value it cannot read', () => {
    expect(formatEventTime('not a date')).toBe('not a date')
  })
})

describe('dayParts', () => {
  it('splits a start time into month, day and weekday for the agenda gutter', () => {
    expect(dayParts('2026-12-01T18:00:00+00:00', { locale: 'en-US', timeZone: 'UTC' })).toEqual({
      month: 'Dec', day: '1', weekday: 'Tue',
    })
  })
})

describe('describeEventTime: say where the event is AND what that is for you', () => {
  const iso = '2026-12-01T18:00:00+00:00'
  const options = { locale: 'en-US' }

  it('gives the host’s time and place first, then the viewer’s own time', () => {
    const { primary, yours } = describeEventTime(iso, 'Europe/Helsinki', { ...options, viewerZone: 'America/Los_Angeles' })
    expect(primary).toMatch(/8:00 PM/) // 18:00 UTC is 20:00 in Helsinki
    expect(primary).toMatch(/\(Helsinki\stime\)/)
    expect(yours).toMatch(/^Your time: /)
    expect(yours).toMatch(/10:00 AM/)
    expect(yours).toMatch(/PST/)
  })

  it('keeps "(Helsinki time)" together so it never wraps with "time)" alone on a line', () => {
    const { primary } = describeEventTime(iso, 'Europe/Helsinki', { ...options, viewerZone: 'UTC' })
    expect(primary).toContain('(Helsinki\u00a0time)')
  })

  it('does not repeat itself when the viewer is in the same zone', () => {
    const { primary, yours } = describeEventTime(iso, 'Europe/Helsinki', { ...options, viewerZone: 'Europe/Helsinki' })
    expect(primary).toMatch(/\(Helsinki\stime\)/)
    expect(yours).toBeNull()
  })

  it('does not repeat itself for two names of the same clock (Calcutta and Kolkata)', () => {
    expect(describeEventTime(iso, 'Asia/Calcutta', { ...options, viewerZone: 'Asia/Kolkata' }).yours).toBeNull()
  })

  it('names the day correctly when the two places are on different dates', () => {
    const { primary, yours } = describeEventTime(iso, 'Asia/Tokyo', { ...options, viewerZone: 'America/Los_Angeles' })
    expect(primary).toMatch(/Dec 2/) // 03:00 on the 2nd in Tokyo
    expect(yours).toMatch(/Dec 1/) // 10:00 on the 1st in Los Angeles
  })

  it('falls back to the viewer’s own time for an old event with no zone saved', () => {
    const { primary, yours } = describeEventTime(iso, null, { ...options, viewerZone: 'America/Los_Angeles' })
    expect(primary).toMatch(/10:00 AM/)
    expect(primary).not.toMatch(/time\)/)
    expect(yours).toBeNull()
  })

  it('returns the original text for a value it cannot read', () => {
    expect(describeEventTime('not a date', 'UTC', options).primary).toBe('not a date')
  })
})
