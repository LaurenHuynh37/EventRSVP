import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { eventRow } from '../test/fixtures'
import { EventDetails } from './EventDetails'

// Tests run with the viewer in UTC (see test/setup.ts).
const show = (over: Parameters<typeof eventRow>[0]) => render(<EventDetails event={eventRow({ startsAt: '2099-12-01T18:00:00+00:00', ...over })} />)

describe('EventDetails', () => {
  it('tells a guest in another zone both the host’s time and their own', () => {
    show({ timeZone: 'Asia/Tokyo' })
    expect(screen.getByText(/3:00 AM.*\(Tokyo time\)/)).toBeInTheDocument()
    expect(screen.getByText(/^Your time: .*6:00 PM/)).toBeInTheDocument()
  })

  it('says it once when the guest is in the same zone', () => {
    show({ timeZone: 'UTC' })
    expect(screen.getByText(/6:00 PM.*\(UTC time\)/)).toBeInTheDocument()
    expect(screen.queryByText(/Your time/)).not.toBeInTheDocument()
  })

  it('still works for an old event with no zone saved', () => {
    show({ timeZone: null })
    expect(screen.getByText(/6:00 PM/)).toBeInTheDocument()
    expect(screen.queryByText(/Your time/)).not.toBeInTheDocument()
  })

  it('marks the moment up as a time element a machine can read', () => {
    const { container } = show({ timeZone: 'Asia/Tokyo' })
    expect(container.querySelector('time')).toHaveAttribute('datetime', '2099-12-01T18:00:00+00:00')
  })
})
