// Times. The server stores an exact moment; each person should see it in
// their own timezone, with the zone named so nobody has to guess.

import { browserTimeZone, placeName } from './timeZones'

interface FormatOptions {
  locale?: string
  timeZone?: string
}

export function formatEventTime(iso: string, { locale, timeZone }: FormatOptions = {}): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date)
}

// The pieces of a start time the events agenda lays out in its date gutter.
export function dayParts(iso: string, { locale, timeZone }: FormatOptions = {}) {
  const parts = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone })
    .formatToParts(new Date(iso))
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { month: pick('month'), day: pick('day'), weekday: pick('weekday') }
}

// What to show for an event's start: where it is, and what that is for YOU.
//   primary: the host's time and place ("Tue, Dec 1, 8:00 PM GMT+2 (Helsinki time)")
//   yours:   the viewer's own time, or null when it would only repeat the first line
// An old event with no zone saved is simply shown in the viewer's zone.
export function describeEventTime(
  iso: string,
  eventZone: string | null,
  { locale, viewerZone = browserTimeZone() }: { locale?: string; viewerZone?: string } = {},
): { primary: string; yours: string | null } {
  if (Number.isNaN(new Date(iso).getTime())) return { primary: iso, yours: null }

  const inViewerZone = formatEventTime(iso, { locale, timeZone: viewerZone })
  if (!eventZone) return { primary: inViewerZone, yours: null }

  const inEventZone = formatEventTime(iso, { locale, timeZone: eventZone })
  // Compare what is shown, not the zone names: Asia/Calcutta and Asia/Kolkata are one clock.
  return {
    // \u00a0 (a non-breaking space) keeps "(Helsinki time)" from wrapping with "time)" alone on a line
    primary: `${inEventZone} (${placeName(eventZone)}\u00a0time)`,
    yours: inEventZone === inViewerZone ? null : `Your time: ${inViewerZone}`,
  }
}
