import { describe, expect, it } from 'vitest'
import {
  browserTimeZone,
  isKnownTimeZone,
  isoToZonedInput,
  modernTimeZoneName,
  placeName,
  timeZoneOptions,
  zonedTimeToIso,
} from './timeZones'

const ok = (iso: string) => ({ ok: true, iso })

describe('zonedTimeToIso: a wall-clock time in a chosen zone, as an exact moment', () => {
  it('uses the zone, not the browser: 10:00 in Los Angeles is 18:00 UTC in winter', () => {
    expect(zonedTimeToIso('2026-12-01T10:00', 'America/Los_Angeles')).toEqual(ok('2026-12-01T18:00:00.000Z'))
  })

  it('knows about daylight saving: the same wall time is an hour earlier in UTC in summer', () => {
    expect(zonedTimeToIso('2026-07-01T10:00', 'America/Los_Angeles')).toEqual(ok('2026-07-01T17:00:00.000Z'))
  })

  it('handles zones east of UTC, including across midnight', () => {
    expect(zonedTimeToIso('2026-12-01T18:00', 'Asia/Tokyo')).toEqual(ok('2026-12-01T09:00:00.000Z'))
    expect(zonedTimeToIso('2026-12-01T01:00', 'Asia/Tokyo')).toEqual(ok('2026-11-30T16:00:00.000Z'))
  })

  it('handles half-hour and 45-minute offsets', () => {
    expect(zonedTimeToIso('2026-12-01T12:00', 'Asia/Kolkata')).toEqual(ok('2026-12-01T06:30:00.000Z'))
    expect(zonedTimeToIso('2026-12-01T12:00', 'Asia/Kathmandu')).toEqual(ok('2026-12-01T06:15:00.000Z'))
  })

  it('handles southern-hemisphere daylight saving (summer in December)', () => {
    expect(zonedTimeToIso('2026-12-01T09:00', 'Australia/Sydney')).toEqual(ok('2026-11-30T22:00:00.000Z'))
  })

  it('treats UTC as itself', () => {
    expect(zonedTimeToIso('2099-12-01T18:00', 'UTC')).toEqual(ok('2099-12-01T18:00:00.000Z'))
  })

  it('refuses a time that does not exist because the clocks skipped forward', () => {
    // 2:30 am on 8 March 2026 never happens in New York: 1:59 jumps to 3:00.
    expect(zonedTimeToIso('2026-03-08T02:30', 'America/New_York')).toEqual({ ok: false, reason: 'missing' })
    expect(zonedTimeToIso('2026-03-08T03:30', 'America/New_York')).toEqual(ok('2026-03-08T07:30:00.000Z'))
  })

  it('takes the first of two when the clocks go back and a time happens twice', () => {
    // 1:30 am on 1 November 2026 happens twice in New York; the first is still daylight time.
    expect(zonedTimeToIso('2026-11-01T01:30', 'America/New_York')).toEqual(ok('2026-11-01T05:30:00.000Z'))
  })

  it.each(['', 'tomorrow', '2026-12-01', '2026-12-01T18:00:00', '2026-13-01T10:00', '2026-12-32T10:00', '2026-12-01T25:00'])(
    'rejects %j as unreadable',
    (local) => {
      expect(zonedTimeToIso(local, 'UTC')).toEqual({ ok: false, reason: 'invalid' })
    },
  )

  it('rejects a zone that is not real', () => {
    expect(zonedTimeToIso('2026-12-01T18:00', 'Mars/Olympus_Mons')).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('isoToZonedInput: an exact moment, as the wall clock in a zone', () => {
  it('shows the time as people in that zone read it, even when that is another day', () => {
    expect(isoToZonedInput('2026-12-01T18:00:00+00:00', 'Asia/Tokyo')).toBe('2026-12-02T03:00')
    expect(isoToZonedInput('2026-12-01T18:00:00+00:00', 'America/Los_Angeles')).toBe('2026-12-01T10:00')
  })

  it('is the exact inverse of zonedTimeToIso', () => {
    for (const zone of ['America/New_York', 'Asia/Kolkata', 'Pacific/Auckland', 'UTC']) {
      const result = zonedTimeToIso('2027-06-15T21:15', zone)
      expect(result.ok && isoToZonedInput(result.iso, zone)).toBe('2027-06-15T21:15')
    }
  })

  it('returns an empty string for something it cannot read', () => {
    expect(isoToZonedInput('nope', 'UTC')).toBe('')
  })
})

describe('time zone names', () => {
  it('knows the viewer’s own zone (tests run in UTC)', () => {
    expect(browserTimeZone()).toBe('UTC')
  })

  it('recognises real IANA names and nothing else', () => {
    for (const name of ['UTC', 'Europe/London', 'Asia/Tokyo', 'America/Argentina/Buenos_Aires']) {
      expect(isKnownTimeZone(name), name).toBe(true)
    }
    for (const name of ['', 'GMT+3', '+03:00', 'Mars/Olympus_Mons', 'europe/london', '../etc/passwd', 'Europe/London/../Paris']) {
      expect(isKnownTimeZone(name), name).toBe(false)
    }
  })

  it('names a place by its last part', () => {
    expect(placeName('Europe/Helsinki')).toBe('Helsinki')
    expect(placeName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
    expect(placeName('UTC')).toBe('UTC')
  })
})

describe('modernTimeZoneName', () => {
  it('replaces the older names browsers still report with the current ones', () => {
    expect(modernTimeZoneName('Asia/Calcutta')).toBe('Asia/Kolkata')
    expect(modernTimeZoneName('Asia/Katmandu')).toBe('Asia/Kathmandu')
    expect(modernTimeZoneName('America/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires')
    expect(modernTimeZoneName('Europe/Kiev')).toBe('Europe/Kyiv')
  })

  it('leaves every other name alone', () => {
    expect(modernTimeZoneName('Europe/London')).toBe('Europe/London')
    expect(modernTimeZoneName('UTC')).toBe('UTC')
  })
})

describe('timeZoneOptions', () => {
  const winter = new Date('2026-12-01T12:00:00Z')
  const labelOf = (zone: string, now = winter) => timeZoneOptions(now).find((o) => o.value === zone)?.label

  it('shows each zone with its current offset, so "which one is mine" is answerable', () => {
    expect(labelOf('Europe/Helsinki')).toBe('Europe/Helsinki (GMT+2)')
    expect(labelOf('America/New_York')).toBe('America/New York (GMT-5)')
    expect(labelOf('Asia/Kolkata')).toBe('Asia/Kolkata (GMT+5:30)')
  })

  it('follows daylight saving for the date in question', () => {
    expect(labelOf('Europe/Helsinki', new Date('2026-07-01T12:00:00Z'))).toBe('Europe/Helsinki (GMT+3)')
  })

  it('always includes the viewer’s zone and UTC, with no duplicates', () => {
    const values = timeZoneOptions(winter).map((o) => o.value)
    expect(values).toContain('UTC')
    expect(values).toContain(browserTimeZone())
    expect(new Set(values).size).toBe(values.length)
  })

  it('offers a full world list, in alphabetical order', () => {
    const values = timeZoneOptions(winter).map((o) => o.value)
    expect(values.length).toBeGreaterThan(300)
    expect(values).toEqual([...values].sort())
  })

  it('offers the modern name for the places browsers still list under an older one', () => {
    const values = timeZoneOptions(winter).map((o) => o.value)
    expect(values).toContain('Asia/Kolkata')
    expect(values).not.toContain('Asia/Calcutta')
  })

  it('offers only names that pass our own check', () => {
    for (const { value } of timeZoneOptions(winter)) expect(isKnownTimeZone(value), value).toBe(true)
  })
})
