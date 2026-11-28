// Time zones, without a library: just what the browser already knows (Intl).
//
// The server stores an exact MOMENT. The host, though, thinks in wall-clock
// time in some place ("6pm in Helsinki"). This turns that wall-clock time plus
// a zone into the exact moment, and back, so an event means the same thing to
// everybody however far away they are.

export type ZonedResult = { ok: true; iso: string } | { ok: false; reason: 'invalid' | 'missing' }

const WALL_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const DAY_MS = 86_400_000

// Browsers still report some zones under their older names. The server accepts
// both, but people (and the picker) should see the current one.
const MODERN_NAMES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Macao': 'Asia/Macau',
  'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Godthab': 'America/Nuuk',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Africa/Asmera': 'Africa/Asmara',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
}

export function modernTimeZoneName(name: string): string {
  return MODERN_NAMES[name] ?? name
}

export function browserTimeZone(): string {
  try {
    return modernTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
  } catch {
    return 'UTC'
  }
}

// ---------- the list of zones ----------

// Used only where the browser can't list zones itself (very old browsers).
const FALLBACK_ZONES = [
  'Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver', 'America/Chicago',
  'America/New_York', 'America/Sao_Paulo', 'Atlantic/Reykjavik', 'Europe/London', 'Europe/Paris', 'Europe/Helsinki',
  'Africa/Cairo', 'Africa/Johannesburg', 'Asia/Riyadh', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Bangkok', 'Asia/Shanghai',
  'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland',
]

function listedZones(): string[] {
  const listing = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf
  return listing ? listing('timeZone') : FALLBACK_ZONES
}

function allZoneNames(): Set<string> {
  // "UTC" is a valid choice that browsers' lists often leave out; the viewer's own zone must always be offered.
  return new Set([...listedZones().map(modernTimeZoneName), 'UTC', browserTimeZone()])
}

// An IANA name: each part starts with a capital ("Europe/London", "UTC").
// That rules out lowercase spellings, offsets like "+03:00", and path tricks.
const IANA_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/

// True for a real zone NAME. The browser's own time engine is the judge, so
// every valid IANA name passes, including ones its picker list leaves out.
// Offsets such as "GMT+3" are refused on purpose: a name knows about daylight
// saving, an offset does not (the server agrees).
export function isKnownTimeZone(name: string): boolean {
  if (!IANA_SHAPE.test(name)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name })
    return true
  } catch {
    return false
  }
}

// "America/Argentina/Buenos_Aires" -> "Buenos Aires"
export function placeName(timeZone: string): string {
  return (timeZone.split('/').pop() ?? timeZone).replaceAll('_', ' ')
}

function offsetLabel(timeZone: string, at: Date): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')
  return part?.value ?? 'GMT'
}

// Every zone, as { value: "Europe/Helsinki", label: "Europe/Helsinki (GMT+2)" }.
// The offset is the one in force on the date being asked about, so daylight
// saving shows up and "which one is mine" has an answer.
export function timeZoneOptions(at: Date = new Date()): { value: string; label: string }[] {
  return [...allZoneNames()].sort().map((value) => ({
    value,
    label: `${value.replaceAll('_', ' ')} (${offsetLabel(value, at)})`,
  }))
}

// ---------- wall clock <-> exact moment ----------

function wallClockOf(timeZone: string, utcMs: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(utcMs))
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

// How far ahead of UTC the zone's clocks are at that moment.
function offsetMs(timeZone: string, utcMs: number): number {
  const wall = wallClockOf(timeZone, utcMs) // minute precision, so compare against whole minutes
  return Date.parse(wall + ':00Z') - Math.floor(utcMs / 60_000) * 60_000
}

// "6pm on 1 December, in Helsinki" -> the exact moment that is.
export function zonedTimeToIso(local: string, timeZone: string): ZonedResult {
  const invalid = { ok: false, reason: 'invalid' } as const
  if (!WALL_CLOCK.test(local) || !isKnownTimeZone(timeZone)) return invalid

  const wallAsUtc = Date.parse(local + ':00Z')
  // Month 13, day 32, hour 25 ... roll over instead of failing; catch that.
  if (Number.isNaN(wallAsUtc) || new Date(wallAsUtc).toISOString().slice(0, 16) !== local) return invalid

  // The offset can change within a day (daylight saving), so try the one in
  // force a day before and a day after, and keep whichever candidate really
  // does read back as the wall-clock time that was asked for.
  const candidates = new Set([
    wallAsUtc - offsetMs(timeZone, wallAsUtc - DAY_MS),
    wallAsUtc - offsetMs(timeZone, wallAsUtc + DAY_MS),
  ])
  const real = [...candidates].filter((utcMs) => wallClockOf(timeZone, utcMs) === local).sort((a, b) => a - b)

  // None: the clocks skipped that time. Two: the clocks went back and it happened twice; take the first.
  if (real.length === 0) return { ok: false, reason: 'missing' }
  return { ok: true, iso: new Date(real[0]).toISOString() }
}

// An exact moment -> the wall-clock time in that zone, as a datetime-local value.
export function isoToZonedInput(iso: string, timeZone: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  try {
    return wallClockOf(timeZone, ms)
  } catch {
    return ''
  }
}
