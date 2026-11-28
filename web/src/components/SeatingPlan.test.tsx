import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { counts } from '../test/fixtures'
import { SeatingPlan } from './SeatingPlan'

const zero = counts({ going: 0, waitlisted: 0, maybe: 0, declined: 0, pending: 0 })
const seats = (container: HTMLElement, kind?: string) =>
  container.querySelectorAll(kind ? `[data-seat="${kind}"]` : '[data-seat]')

describe('SeatingPlan', () => {
  it('draws a chair per seat, filled for guests who are going', () => {
    const { container } = render(<SeatingPlan capacity={4} counts={{ ...zero, going: 3 }} />)
    expect(seats(container)).toHaveLength(4)
    expect(seats(container, 'filled')).toHaveLength(3)
    expect(seats(container, 'open')).toHaveLength(1)
  })

  it('states the facts in a sentence, which is what a screen reader gets', () => {
    render(<SeatingPlan capacity={8} counts={{ ...zero, going: 3, waitlisted: 2 }} />)
    expect(screen.getByText('3 of 8 seats taken, 2 on the waitlist')).toBeInTheDocument()
  })

  it('hides the drawing itself from screen readers', () => {
    const { container } = render(<SeatingPlan capacity={4} counts={zero} />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('lines up the waitlist as numbered places', () => {
    const { container } = render(<SeatingPlan capacity={2} counts={{ ...zero, going: 2, waitlisted: 3 }} />)
    expect(Array.from(container.querySelectorAll('[data-queue]')).map((e) => e.textContent)).toEqual(['1', '2', '3'])
  })

  it('shortens a long waitlist instead of filling the screen', () => {
    const { container } = render(<SeatingPlan capacity={2} counts={{ ...zero, going: 2, waitlisted: 10 }} />)
    const chips = Array.from(container.querySelectorAll('[data-queue]')).map((e) => e.textContent)
    expect(chips).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '+2'])
  })

  it('switches to rows of chairs for a bigger event', () => {
    const { container } = render(<SeatingPlan capacity={20} counts={{ ...zero, going: 5 }} />)
    expect(container.firstElementChild).toHaveAttribute('data-kind', 'rows')
    expect(seats(container)).toHaveLength(20)
  })

  it('draws no chairs at all for a very large event, only the numbers', () => {
    const { container } = render(<SeatingPlan capacity={200} counts={{ ...zero, going: 43 }} />)
    expect(container.firstElementChild).toHaveAttribute('data-kind', 'count')
    expect(seats(container)).toHaveLength(0)
    expect(screen.getByText('43 of 200 seats taken')).toBeInTheDocument()
  })

  it('shows a table with no fixed chairs when there is no limit', () => {
    const { container } = render(<SeatingPlan capacity={null} counts={{ ...zero, going: 4 }} />)
    expect(container.firstElementChild).toHaveAttribute('data-kind', 'open')
    expect(seats(container)).toHaveLength(0)
    expect(screen.getByText('4 going, no limit on seats')).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(<SeatingPlan capacity={6} counts={{ ...zero, going: 2, waitlisted: 1 }} />)
    expect(await axe(container)).toHaveNoViolations()
  })
})
