import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { ApiError } from '../api/errors'
import type { Api } from '../api/types'
import { fakeApi, fakeAuth, session } from '../test/fakes'
import { eventRow, rsvp } from '../test/fixtures'
import { currentPath, renderApp } from '../test/renderApp'

const EVENT_ID = eventRow().id
// A different user from the host: their id does not match event.hostId.
const guestSession = () => session({ userId: 'guest-user-id', email: 'bob@example.com' })
const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

function open(scripted: Partial<Api> = {}) {
  const api = fakeApi({
    getEvent: async () => eventRow({ title: 'Launch party', location: 'HQ' }),
    getMyRsvp: async () => rsvp({ status: 'pending', name: null }),
    ...scripted,
  })
  return renderApp(`/events/${EVENT_ID}`, { api, auth: fakeAuth(guestSession()) })
}

describe('guest view of an event (logged in)', () => {
  it('shows the event and the reply card', async () => {
    const { api } = open()
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
    expect(screen.getByText('HQ')).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Will you come?' })).toBeInTheDocument()
    expect(api.getMyRsvp).toHaveBeenCalledWith(EVENT_ID)
  })

  it('shows none of the host’s tools, and never asks for the guest list', async () => {
    const { api } = open()
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(screen.queryByRole('button', { name: /edit event|delete event|send invite/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Email to invite')).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Guest list' })).not.toBeInTheDocument()
    expect(screen.queryByText(/seats taken/)).not.toBeInTheDocument()
    expect(api.listGuests).not.toHaveBeenCalled()
  })

  it('does not ask a logged-in guest for their name', async () => {
    open()
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(screen.queryByLabelText(/your name/i)).not.toBeInTheDocument()
  })

  it('shows an earlier reply as already chosen', async () => {
    open({ getMyRsvp: async () => rsvp({ status: 'maybe' }) })
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(pressed()).toEqual(['Maybe'])
  })

  it('replies in one tap using the logged-in route', async () => {
    const { api, user } = open({ setMyRsvp: async () => rsvp({ status: 'going' }) })
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    expect(api.setMyRsvp).toHaveBeenCalledWith(EVENT_ID, 'yes')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('You have a seat.'))
    expect(api.setInviteRsvp).not.toHaveBeenCalled()
  })

  it('explains the waitlist', async () => {
    const { user } = open({ setMyRsvp: async () => rsvp({ status: 'waitlisted' }) })
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/move to going automatically/i))
  })

  it('keeps the previous answer and says what went wrong when a reply fails', async () => {
    const { user } = open({
      getMyRsvp: async () => rsvp({ status: 'maybe' }),
      setMyRsvp: async () => {
        throw new ApiError('NETWORK', 'down', 0)
      },
    })
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    expect(pressed()).toEqual(['Maybe'])
  })

  it('treats an event you cannot see exactly like one that does not exist', async () => {
    open({
      getEvent: async () => {
        throw new ApiError('NOT_FOUND', 'Event not found.', 404)
      },
    })
    expect(await screen.findByText("This page doesn't exist, or you don't have access to it.")).toBeInTheDocument()
  })

  it('shows the same message if you have no invite of your own', async () => {
    open({
      getMyRsvp: async () => {
        throw new ApiError('NOT_FOUND', 'Event not found.', 404)
      },
    })
    expect(await screen.findByText("This page doesn't exist, or you don't have access to it.")).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Will you come?' })).not.toBeInTheDocument()
  })

  it('offers a way back to your events', async () => {
    const { user } = open({ listEvents: async () => [] })
    await screen.findByRole('group', { name: 'Will you come?' })
    await user.click(screen.getByRole('link', { name: 'Your events' }))
    expect(currentPath()).toBe('/')
  })

  it('has no accessibility violations', async () => {
    const { container } = open()
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(await axe(container)).toHaveNoViolations()
  })
})
