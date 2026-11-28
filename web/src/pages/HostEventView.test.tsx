import { describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { ApiError } from '../api/errors'
import type { Api, Guest } from '../api/types'
import { fakeApi, fakeAuth, session } from '../test/fakes'
import { eventRow, guest, HOST_ID } from '../test/fixtures'
import { currentPath, renderApp } from '../test/renderApp'

const EVENT_ID = eventRow().id
const alice = guest({ id: 'a1', email: 'alice@example.com', name: 'Alice', status: 'going', inviteToken: 'tok-a' })
const bob = guest({ id: 'a2', email: 'bob@example.com', name: null, status: 'going', inviteToken: 'tok-b' })
const carol = guest({ id: 'a3', email: 'carol@example.com', name: 'Carol', status: 'waitlisted', inviteToken: 'tok-c' })

function open(scripted: Partial<Api> = {}) {
  const api = fakeApi({
    getEvent: async () => eventRow({ capacity: 2 }),
    listGuests: async () => [alice, bob, carol],
    listEvents: async () => [],
    ...scripted,
  })
  return renderApp(`/events/${EVENT_ID}`, { api, auth: fakeAuth(session({ userId: HOST_ID })) })
}

const guestRows = () => within(screen.getByRole('list', { name: 'Guest list' })).getAllByRole('listitem')

describe('host event page', () => {
  it('shows the event', async () => {
    open({ getEvent: async () => eventRow({ title: 'Launch party', location: 'HQ, 1 Main St', description: 'Cake at 7.' }) })
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
    expect(screen.getByText('HQ, 1 Main St')).toBeInTheDocument()
    expect(screen.getByText('Cake at 7.')).toBeInTheDocument()
  })

  it('tells the host the time where the event is, and tells a viewer elsewhere what that is for them', async () => {
    open({ getEvent: async () => eventRow({ startsAt: '2099-12-01T18:00:00+00:00', timeZone: 'Asia/Tokyo' }) })
    expect(await screen.findByText(/3:00 AM.*\(Tokyo time\)/)).toBeInTheDocument()
    expect(screen.getByText(/^Your time: .*6:00 PM/)).toBeInTheDocument() // the test viewer is in UTC
  })

  it('says it is loading', async () => {
    open({ getEvent: () => new Promise(() => {}) })
    expect(await screen.findByText('Loading event…')).toBeInTheDocument()
  })

  it('draws the seating plan from the guest list', async () => {
    open()
    expect(await screen.findByText('2 of 2 seats taken, 1 on the waitlist')).toBeInTheDocument()
  })

  it('lists every guest with their name, email and status', async () => {
    open()
    await screen.findByRole('list', { name: 'Guest list' })
    expect(screen.getByRole('heading', { name: 'Guests (3)' })).toBeInTheDocument()
    const rows = guestRows()
    expect(rows).toHaveLength(3)
    expect(within(rows[0]).getByText('alice@example.com')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Alice')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Going')).toBeInTheDocument()
    expect(within(rows[2]).getByText('On the waitlist')).toBeInTheDocument()
  })

  it('invites you to add the first guest when there are none', async () => {
    open({ listGuests: async () => [] })
    expect(await screen.findByText('No one invited yet. Add an email below to send your first invite.')).toBeInTheDocument()
  })

  it('has no reply card, because the host is not a guest', async () => {
    open()
    await screen.findByRole('list', { name: 'Guest list' })
    expect(screen.queryByText('Will you come?')).not.toBeInTheDocument()
  })

  it('puts the event name in the tab title', async () => {
    open({ getEvent: async () => eventRow({ title: 'Launch party' }) })
    await screen.findByRole('heading', { level: 1 })
    expect(document.title).toContain('Launch party')
  })

  it('explains when the event is missing or not yours to see', async () => {
    open({
      getEvent: async () => {
        throw new ApiError('NOT_FOUND', 'Event not found.', 404)
      },
    })
    expect(await screen.findByText("This page doesn't exist, or you don't have access to it.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to your events' })).toHaveAttribute('href', '/')
  })

  it('needs a login', async () => {
    renderApp(`/events/${EVENT_ID}`, { auth: fakeAuth(null) })
    await screen.findByRole('heading', { name: 'Log in' })
    expect(currentPath()).toBe(`/login?next=%2Fevents%2F${EVENT_ID}`)
  })
})

describe('inviting', () => {
  it('sends an invite, adds the guest to the list, and clears the field', async () => {
    const dave = guest({ id: 'a4', email: 'dave@example.com', name: null, status: 'pending', inviteToken: 'tok-d' })
    const { api, user } = open({ inviteGuest: async () => dave })
    await user.type(await screen.findByLabelText('Email to invite'), 'dave@example.com')
    await user.click(screen.getByRole('button', { name: 'Send invite' }))
    expect(api.inviteGuest).toHaveBeenCalledWith(EVENT_ID, 'dave@example.com')
    expect(await screen.findByText(/Invite sent to dave@example.com/)).toBeInTheDocument()
    expect(screen.getByLabelText('Email to invite')).toHaveValue('')
    expect(screen.getByRole('heading', { name: 'Guests (4)' })).toBeInTheDocument()
    expect(within(guestRows()[3]).getByText('Not replied yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy link for dave@example.com' })).toBeInTheDocument()
  })

  it('checks the address before sending anything', async () => {
    const { api, user } = open()
    await user.type(await screen.findByLabelText('Email to invite'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Send invite' }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(api.inviteGuest).not.toHaveBeenCalled()
  })

  it('shows the server’s reason beside the field when it refuses', async () => {
    const { user } = open({
      inviteGuest: async () => {
        throw new ApiError('BAD_REQUEST', 'That email has already been invited.', 400)
      },
    })
    await user.type(await screen.findByLabelText('Email to invite'), 'bob@example.com')
    await user.click(screen.getByRole('button', { name: 'Send invite' }))
    expect(await screen.findByText('That email has already been invited.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email to invite')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Send invite' })).toBeEnabled()
  })

  it('says "Sending…" and blocks a second send while waiting', async () => {
    let finish: (g: Guest) => void = () => {}
    const { user } = open({ inviteGuest: () => new Promise((resolve) => (finish = resolve)) })
    await user.type(await screen.findByLabelText('Email to invite'), 'dave@example.com')
    await user.click(screen.getByRole('button', { name: 'Send invite' }))
    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled()
    finish(guest({ id: 'a4', email: 'dave@example.com', status: 'pending' }))
    await screen.findByText(/Invite sent/)
  })

  it('copies a guest’s private link', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('button', { name: 'Copy link for carol@example.com' }))
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/invite/tok-c`)
  })
})

describe('removing a guest', () => {
  it('asks first, and does nothing if you keep them', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Remove bob@example.com' }))
    expect(screen.getByText("Remove bob@example.com? They'll lose access to this event.")).toBeInTheDocument()
    expect(api.revokeInvite).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Keep' }))
    expect(guestRows()).toHaveLength(3)
  })

  it('removes them, then reloads the list so a promoted guest shows as going', async () => {
    let lists = 0
    const promoted = [alice, { ...carol, status: 'going' as const }]
    const { api, user } = open({
      listGuests: async () => (lists++ === 0 ? [alice, bob, carol] : promoted),
      revokeInvite: async () => {},
    })
    await user.click(await screen.findByRole('button', { name: 'Remove bob@example.com' }))
    await user.click(screen.getByRole('button', { name: 'Remove invite' }))
    expect(api.revokeInvite).toHaveBeenCalledWith(EVENT_ID, 'a2')
    await waitFor(() => expect(guestRows()).toHaveLength(2))
    expect(screen.getByText('2 of 2 seats taken')).toBeInTheDocument()
    expect(within(guestRows()[1]).getByText('Going')).toBeInTheDocument()
  })

  it('says so when removing fails', async () => {
    const { user } = open({
      revokeInvite: async () => {
        throw new ApiError('NETWORK', 'down', 0)
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Remove bob@example.com' }))
    await user.click(screen.getByRole('button', { name: 'Remove invite' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    expect(guestRows()).toHaveLength(3)
  })
})

describe('editing the event', () => {
  it('opens a form filled with the current details', async () => {
    const { user } = open({ getEvent: async () => eventRow({ title: 'Launch party', capacity: 2, location: 'HQ' }) })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    expect(screen.getByLabelText('Title')).toHaveValue('Launch party')
    expect(screen.getByLabelText('Location')).toHaveValue('HQ')
    expect(screen.getByLabelText('Capacity')).toHaveValue('2')
  })

  it('shows the start as the clock reads in the event’s own zone', async () => {
    const { user } = open({ getEvent: async () => eventRow({ startsAt: '2099-12-01T18:00:00+00:00', timeZone: 'Asia/Tokyo' }) })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Tokyo')
    expect(screen.getByLabelText('Starts')).toHaveValue('2099-12-02T03:00') // 18:00 UTC is 03:00 the next day in Tokyo
  })

  it('saving without touching the time leaves the moment exactly where it was', async () => {
    const { api, user } = open({
      getEvent: async () => eventRow({ startsAt: '2099-12-01T18:00:00+00:00', timeZone: 'Asia/Tokyo' }),
      updateEvent: async () => eventRow(),
    })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(api.updateEvent.mock.calls[0][1]).toMatchObject({ startsAt: '2099-12-01T18:00:00.000Z', timeZone: 'Asia/Tokyo' })
  })

  it('moves the moment when the zone changes but the clock time is kept', async () => {
    const { api, user } = open({
      getEvent: async () => eventRow({ startsAt: '2099-12-01T18:00:00+00:00', timeZone: 'Asia/Tokyo' }),
      updateEvent: async () => eventRow(),
    })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.selectOptions(screen.getByLabelText('Time zone'), 'Europe/London')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    // 03:00 on the 2nd, now read in London (UTC in winter)
    expect(api.updateEvent.mock.calls[0][1]).toMatchObject({ startsAt: '2099-12-02T03:00:00.000Z', timeZone: 'Europe/London' })
  })

  it('refuses to move the start into the past', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.clear(screen.getByLabelText('Starts'))
    await user.type(screen.getByLabelText('Starts'), '1998-05-04T10:00')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Choose a time in the future.')).toBeInTheDocument()
    expect(api.updateEvent).not.toHaveBeenCalled()
  })

  describe('an event that has already started', () => {
    const started = () => eventRow({ startsAt: '2020-01-01T00:00:00+00:00', timeZone: 'UTC', title: 'Old party' })

    it('can still be edited, as long as its start is left alone', async () => {
      const { api, user } = open({ getEvent: async () => started(), updateEvent: async () => started() })
      await user.click(await screen.findByRole('button', { name: 'Edit event' }))
      await user.clear(screen.getByLabelText('Title'))
      await user.type(screen.getByLabelText('Title'), 'Old party (fixed typo)')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      expect(api.updateEvent).toHaveBeenCalledOnce()
      expect(api.updateEvent.mock.calls[0][1]).toMatchObject({ title: 'Old party (fixed typo)', startsAt: '2020-01-01T00:00:00.000Z' })
    })

    it('still cannot be moved to a different past time', async () => {
      const { api, user } = open({ getEvent: async () => started() })
      await user.click(await screen.findByRole('button', { name: 'Edit event' }))
      await user.clear(screen.getByLabelText('Starts'))
      await user.type(screen.getByLabelText('Starts'), '2020-02-02T00:00')
      await user.click(screen.getByRole('button', { name: 'Save changes' }))
      expect(await screen.findByText('Choose a time in the future.')).toBeInTheDocument()
      expect(api.updateEvent).not.toHaveBeenCalled()
    })
  })

  it('saves a new capacity, reloads the guests, and shows the re-seated plan', async () => {
    let lists = 0
    const everyoneGoing = [alice, bob, { ...carol, status: 'going' as const }]
    const { api, user } = open({
      listGuests: async () => (lists++ === 0 ? [alice, bob, carol] : everyoneGoing),
      updateEvent: async (_id, fields) => eventRow({ capacity: fields.capacity ?? null }),
    })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.clear(screen.getByLabelText('Capacity'))
    await user.type(screen.getByLabelText('Capacity'), '4')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(api.updateEvent).toHaveBeenCalledWith(EVENT_ID, expect.objectContaining({ capacity: 4 }))
    expect(await screen.findByText('3 of 4 seats taken')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit event' })).toBeInTheDocument() // form closed
  })

  it('sends null when you clear the limit', async () => {
    const { api, user } = open({ updateEvent: async () => eventRow({ capacity: null }) })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.clear(screen.getByLabelText('Capacity'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(api.updateEvent.mock.calls[0][1].capacity).toBeNull()
  })

  it('cancels without saving', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(api.updateEvent).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
  })

  it('shows the server’s complaint beside the field', async () => {
    const { user } = open({
      updateEvent: async () => {
        throw new ApiError('BAD_REQUEST', 'capacity must be a whole number of 1 or more, or null for no limit.', 400)
      },
    })
    await user.click(await screen.findByRole('button', { name: 'Edit event' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/capacity must be a whole number/)).toBeInTheDocument()
    expect(screen.getByLabelText('Capacity')).toHaveAttribute('aria-invalid', 'true')
  })
})

describe('deleting the event', () => {
  it('asks first, then deletes and returns to your events', async () => {
    const { api, user } = open({ deleteEvent: async () => {} })
    await user.click(await screen.findByRole('button', { name: 'Delete event' }))
    expect(api.deleteEvent).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(api.deleteEvent).toHaveBeenCalledWith(EVENT_ID)
    await waitFor(() => expect(currentPath()).toBe('/'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Your events' })).toBeInTheDocument()
  })

  it('stays put when you keep the event', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Delete event' }))
    await user.click(screen.getByRole('button', { name: 'Keep event' }))
    expect(api.deleteEvent).not.toHaveBeenCalled()
    expect(currentPath()).toBe(`/events/${EVENT_ID}`)
  })
})

describe('when the guest list will not load', () => {
  it('still shows the event, explains, and retries', async () => {
    let attempts = 0
    const { user } = open({
      listGuests: async () => {
        if (attempts++ === 0) throw new ApiError('NETWORK', 'down', 0)
        return [alice]
      },
    })
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Guests (1)' })).toBeInTheDocument()
  })
})

describe('accessibility', () => {
  it('has no violations: normal, with the editor open, and with a confirmation open', async () => {
    const { container, user } = open()
    await screen.findByRole('list', { name: 'Guest list' })
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Remove bob@example.com' }))
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Keep' }))
    await user.click(screen.getByRole('button', { name: 'Edit event' }))
    expect(await axe(container)).toHaveNoViolations()
  })
})
