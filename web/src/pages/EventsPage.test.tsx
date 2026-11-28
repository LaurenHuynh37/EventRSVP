import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { ApiError } from '../api/errors'
import type { EventListItem } from '../api/types'
import { fakeApi, fakeAuth, session } from '../test/fakes'
import { counts, guestItem, hostItem } from '../test/fixtures'
import { currentPath, renderApp } from '../test/renderApp'

// "Now" is fixed so upcoming/past never depends on the day the tests run.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-23T12:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const signedIn = () => fakeAuth(session())
const home = (events: EventListItem[], auth = signedIn()) => {
  const api = fakeApi({ listEvents: async () => events })
  return renderApp('/', { api, auth })
}
const titlesIn = (name: string) =>
  within(screen.getByRole('list', { name })).getAllByRole('listitem').map((li) => within(li).getByRole('link').textContent)

describe('events page', () => {
  it('needs a login, and brings you back after', async () => {
    renderApp('/', { auth: fakeAuth(null) })
    await screen.findByRole('heading', { name: 'Log in' })
    expect(currentPath()).toBe('/login')
  })

  it('is where you land after logging in even if "next" tried to send you to another site', async () => {
    const api = fakeApi({ listEvents: async () => [] })
    const { user } = renderApp('/login?next=%2F%2Fevil.example.com', { api })
    await user.type(await screen.findByLabelText('Email'), 'bob@example.com')
    await user.type(screen.getByLabelText('Password'), 'hunter22')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Your events' })).toBeInTheDocument()
    expect(currentPath()).toBe('/')
  })

  it('says it is loading while the events arrive', async () => {
    const api = fakeApi({ listEvents: () => new Promise(() => {}) }) // never answers
    renderApp('/', { api, auth: signedIn() })
    expect(await screen.findByText('Loading events…')).toBeInTheDocument()
  })

  it('tells you what to do when you have no events', async () => {
    home([])
    expect(await screen.findByText('No events yet. Create one to start inviting people.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /new event|create an event/i }).length).toBeGreaterThan(0)
  })

  it('lists upcoming events soonest first, and past events after, most recent first', async () => {
    home([
      hostItem({ id: 'b', title: 'Later party', startsAt: '2026-12-20T18:00:00+00:00' }),
      guestItem({ id: 'old1', title: 'Long ago', startsAt: '2026-01-05T18:00:00+00:00' }),
      hostItem({ id: 'a', title: 'Sooner party', startsAt: '2026-11-02T18:00:00+00:00' }),
      guestItem({ id: 'old2', title: 'Last week', startsAt: '2026-10-16T18:00:00+00:00' }),
    ])
    expect(await screen.findByRole('list', { name: 'Upcoming events' })).toBeInTheDocument()
    expect(titlesIn('Upcoming events')).toEqual(['Sooner party', 'Later party'])
    expect(titlesIn('Past events')).toEqual(['Last week', 'Long ago'])
  })

  it('omits the past section when there are no past events', async () => {
    home([hostItem()])
    await screen.findByRole('list', { name: 'Upcoming events' })
    expect(screen.queryByRole('list', { name: 'Past events' })).not.toBeInTheDocument()
  })

  it('links each event to its page', async () => {
    home([hostItem({ id: 'e42', title: 'Launch party' })])
    expect(await screen.findByRole('link', { name: 'Launch party' })).toHaveAttribute('href', '/events/e42')
  })

  it('shows a host their seat counts, not a status', async () => {
    home([hostItem({ capacity: 8, counts: counts({ going: 3, waitlisted: 1, maybe: 1 }) })])
    const row = within(await screen.findByRole('listitem'))
    expect(row.getByText("You're hosting")).toBeInTheDocument()
    expect(row.getByText('3 of 8 seats taken, 1 on the waitlist, 1 maybe')).toBeInTheDocument()
  })

  it('shows a guest only their own status', async () => {
    home([guestItem({ myStatus: 'waitlisted' })])
    const row = within(await screen.findByRole('listitem'))
    expect(row.getByText("You're invited")).toBeInTheDocument()
    expect(row.getByText('On the waitlist')).toBeInTheDocument()
    expect(row.queryByText(/seats taken/)).not.toBeInTheDocument()
  })

  it('offers a way to start a new event', async () => {
    home([hostItem()])
    expect(await screen.findByRole('link', { name: 'New event' })).toHaveAttribute('href', '/events/new')
  })

  it('shows who is logged in and logs them out', async () => {
    const auth = fakeAuth(session({ email: 'bob@example.com' }))
    const { user } = home([], auth)
    expect(await screen.findByText('bob@example.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(auth.signOut).toHaveBeenCalled()
    await screen.findByRole('heading', { name: 'Log in' })
  })

  it('explains a failure and lets you retry', async () => {
    let attempts = 0
    const api = fakeApi({
      listEvents: async () => {
        if (attempts++ === 0) throw new ApiError('NETWORK', 'down', 0)
        return [hostItem({ title: 'Launch party' })]
      },
    })
    const { user } = renderApp('/', { api, auth: signedIn() })
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Launch party' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = home([hostItem(), guestItem({ id: 'g', title: 'Other', startsAt: '2026-01-01T00:00:00+00:00' })])
    await screen.findByRole('list', { name: 'Upcoming events' })
    expect(await axe(container)).toHaveNoViolations()
  })
})
