import { describe, expect, it } from 'vitest'
import type { Counts } from '../api/types'
import { countGuests, seatingLayout } from './seating'

const counts = (over: Partial<Counts> = {}): Counts => ({
  going: 0, waitlisted: 0, maybe: 0, declined: 0, pending: 0, ...over,
})

describe('seatingLayout', () => {
  it('draws a table with one chair per seat, filled for guests who are going', () => {
    const layout = seatingLayout(8, counts({ going: 3 }))
    expect(layout.kind).toBe('table')
    expect(layout.seats).toEqual(['filled', 'filled', 'filled', 'open', 'open', 'open', 'open', 'open'])
  })

  it('handles the smallest event: one seat', () => {
    const layout = seatingLayout(1, counts({ going: 1 }))
    expect(layout.seats).toEqual(['filled'])
    expect(layout.summary).toBe('1 of 1 seat taken')
  })

  it('stays a table up to 12 seats, then switches to rows of chairs', () => {
    expect(seatingLayout(12, counts()).kind).toBe('table')
    expect(seatingLayout(13, counts()).kind).toBe('rows')
    expect(seatingLayout(60, counts()).kind).toBe('rows')
  })

  it('stops drawing chairs for very large events and just says the numbers', () => {
    const layout = seatingLayout(200, counts({ going: 43 }))
    expect(layout.kind).toBe('count')
    expect(layout.seats).toEqual([])
    expect(layout.summary).toBe('43 of 200 seats taken')
  })

  it('shows a table with no fixed chairs when there is no limit', () => {
    const layout = seatingLayout(null, counts({ going: 4 }))
    expect(layout.kind).toBe('open')
    expect(layout.seats).toEqual([])
    expect(layout.summary).toBe('4 going, no limit on seats')
  })

  it('lines up the waitlist as numbered places in order', () => {
    const layout = seatingLayout(2, counts({ going: 2, waitlisted: 3 }))
    expect(layout.queue).toEqual([1, 2, 3])
    expect(layout.summary).toBe('2 of 2 seats taken, 3 on the waitlist')
  })

  it('mentions guests who said maybe, since they might still want a seat', () => {
    const layout = seatingLayout(8, counts({ going: 3, waitlisted: 1, maybe: 2 }))
    expect(layout.summary).toBe('3 of 8 seats taken, 1 on the waitlist, 2 maybe')
  })

  it('never draws more filled chairs than there are seats, and says so', () => {
    const layout = seatingLayout(2, counts({ going: 5 }))
    expect(layout.seats).toEqual(['filled', 'filled'])
    expect(layout.summary).toBe('5 going for 2 seats')
  })

  it('reads sensibly with nobody replied yet', () => {
    const layout = seatingLayout(8, counts({ pending: 4 }))
    expect(layout.summary).toBe('0 of 8 seats taken')
    expect(layout.queue).toEqual([])
  })
})

describe('countGuests', () => {
  it('counts a guest list by status, zeros included', () => {
    const guests = [{ status: 'going' }, { status: 'going' }, { status: 'waitlisted' }, { status: 'pending' }] as const
    expect(countGuests([...guests])).toEqual({ going: 2, waitlisted: 1, maybe: 0, declined: 0, pending: 1 })
  })

  it('is all zeros for an empty list', () => {
    expect(countGuests([])).toEqual({ going: 0, waitlisted: 0, maybe: 0, declined: 0, pending: 0 })
  })
})
