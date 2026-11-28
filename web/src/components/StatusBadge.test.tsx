import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Status } from '../api/types'
import { StatusBadge } from './StatusBadge'

describe('StatusBadge', () => {
  it.each<[Status, string]>([
    ['going', 'Going'],
    ['waitlisted', 'On the waitlist'],
    ['maybe', 'Maybe'],
    ['declined', "Can't make it"],
    ['pending', 'Not replied yet'],
  ])('says %s in words', (status, label) => {
    render(<StatusBadge status={status} />)
    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it('draws an icon that screen readers skip, since the words already say it', () => {
    const { container } = render(<StatusBadge status="going" />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })

  it('marks its tone so it can be styled, without colour being the only signal', () => {
    const { container } = render(<StatusBadge status="waitlisted" />)
    expect(container.firstElementChild).toHaveAttribute('data-status', 'waitlisted')
  })
})
