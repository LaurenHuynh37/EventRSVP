// How capacity is drawn: a table with a chair per seat for small events, rows
// of chairs for medium ones, plain numbers for very large ones, and a table
// with no fixed chairs when there is no limit. Pure -- the component only paints it.

import type { Counts, Status } from '../api/types'

export const TABLE_LIMIT = 12
export const ROWS_LIMIT = 60

export interface SeatingLayout {
  kind: 'table' | 'rows' | 'count' | 'open'
  seats: ('filled' | 'open')[]
  // Waitlist places in order: [1, 2, 3] means three people waiting.
  queue: number[]
  // One sentence with all the facts. It is what a screen reader gets,
  // because the drawing itself is decoration.
  summary: string
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

export function seatingLayout(capacity: number | null, counts: Counts): SeatingLayout {
  const queue = Array.from({ length: counts.waitlisted }, (_, i) => i + 1)

  const extras: string[] = []
  if (counts.waitlisted > 0) extras.push(`${counts.waitlisted} on the waitlist`)
  if (counts.maybe > 0) extras.push(`${counts.maybe} maybe`)
  const withExtras = (sentence: string) => [sentence, ...extras].join(', ')

  if (capacity === null) {
    return { kind: 'open', seats: [], queue, summary: withExtras(`${counts.going} going, no limit on seats`) }
  }

  const filled = Math.min(counts.going, capacity)
  const overBooked = counts.going > capacity
  const sentence = overBooked
    ? `${counts.going} going for ${plural(capacity, 'seat')}`
    : `${counts.going} of ${plural(capacity, 'seat')} taken`

  const kind = capacity <= TABLE_LIMIT ? 'table' : capacity <= ROWS_LIMIT ? 'rows' : 'count'
  const seats =
    kind === 'count'
      ? []
      : [...Array<'filled'>(filled).fill('filled'), ...Array<'open'>(capacity - filled).fill('open')]

  return { kind, seats, queue, summary: withExtras(sentence) }
}

// Counts a guest list by status, zeros included -- the shape seatingLayout reads.
export function countGuests(guests: { status: Status }[]): Counts {
  const counts: Counts = { going: 0, waitlisted: 0, maybe: 0, declined: 0, pending: 0 }
  for (const guest of guests) counts[guest.status] += 1
  return counts
}
