import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { ApiError } from '../api/errors'
import { fakeApi } from '../test/fakes'
import { eventRow, inviteLink, rsvp } from '../test/fixtures'
import { renderApp } from '../test/renderApp'

const TOKEN = 'secret-token'
const open = (api = fakeApi({ getInvite: async () => inviteLink() })) => renderApp(`/invite/${TOKEN}`, { api })
const pressed = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

describe('guest invite page (no login)', () => {
  it('loads the invite from the link’s token and shows the event', async () => {
    const { api } = open(
      fakeApi({
        getInvite: async () =>
          inviteLink({ event: eventRow({ title: 'Launch party', location: 'HQ, 1 Main St', description: 'Cake at 7.' }) }),
      }),
    )
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
    expect(api.getInvite).toHaveBeenCalledWith(TOKEN)
    expect(screen.getByText('HQ, 1 Main St')).toBeInTheDocument()
    expect(screen.getByText('Cake at 7.')).toBeInTheDocument()
  })

  it('shows the host’s time and place, then what that is for the guest', async () => {
    open(
      fakeApi({
        getInvite: async () =>
          inviteLink({ event: eventRow({ startsAt: '2099-12-01T18:00:00+00:00', timeZone: 'America/New_York' }) }),
      }),
    )
    expect(await screen.findByText(/1:00 PM.*\(New York time\)/)).toBeInTheDocument() // 18:00 UTC is 13:00 in New York
    expect(screen.getByText(/^Your time: .*6:00 PM/)).toBeInTheDocument() // the test viewer is in UTC
  })

  it('says it is loading rather than showing a blank page', () => {
    open()
    expect(screen.getByRole('status')).toHaveTextContent('Loading invite…')
  })

  it('never asks the guest to log in, and never touches the login system', async () => {
    const { auth } = open()
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByText(/log in|sign in|sign up/i)).not.toBeInTheDocument()
    expect(auth.signIn).not.toHaveBeenCalled()
  })

  it('shows who the invite is for and no one else', async () => {
    open(fakeApi({ getInvite: async () => inviteLink({ rsvp: rsvp({ email: 'newcomer@example.com', status: 'pending', name: null }) }) }))
    expect(await screen.findByText(/newcomer@example.com/)).toBeInTheDocument()
  })

  it('starts with nothing chosen when the guest has not replied', async () => {
    open(fakeApi({ getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }) }))
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(pressed()).toEqual([])
  })

  it('shows an earlier reply as already chosen', async () => {
    open(fakeApi({ getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'maybe', name: 'Newt' }) }) }))
    await screen.findByRole('group', { name: 'Will you come?' })
    expect(pressed()).toEqual(['Maybe'])
    expect(screen.getByLabelText('Your name (optional)')).toHaveValue('Newt')
  })

  it('replies yes in one tap, sending the invite token and no name', async () => {
    const { api, user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }),
        setInviteRsvp: async () => rsvp({ status: 'going', name: null }),
      }),
    )
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    expect(api.setInviteRsvp).toHaveBeenCalledWith(TOKEN, 'yes', undefined)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Going'))
    expect(screen.getByRole('status')).toHaveTextContent('You have a seat.')
  })

  it('sends the typed name along with the answer', async () => {
    const { api, user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }),
        setInviteRsvp: async () => rsvp({ status: 'going', name: 'Newt' }),
      }),
    )
    await user.type(await screen.findByLabelText('Your name (optional)'), 'Newt')
    await user.click(screen.getByRole('button', { name: "I'm going" }))
    expect(api.setInviteRsvp).toHaveBeenCalledWith(TOKEN, 'yes', 'Newt')
  })

  it('tells a waitlisted guest what that means and what to do', async () => {
    const { user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }),
        setInviteRsvp: async () => rsvp({ status: 'waitlisted' }),
      }),
    )
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('On the waitlist'))
    expect(screen.getByRole('status')).toHaveTextContent(/move to going automatically/i)
    expect(pressed()).toEqual(["I'm going"]) // they asked to come
  })

  it('lets a guest change their answer', async () => {
    const { api, user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'waitlisted', name: null }) }),
        setInviteRsvp: async () => rsvp({ status: 'declined' }),
      }),
    )
    await user.click(await screen.findByRole('button', { name: "Can't make it" }))
    expect(api.setInviteRsvp).toHaveBeenCalledWith(TOKEN, 'no', undefined)
    await waitFor(() => expect(pressed()).toEqual(["Can't make it"]))
  })

  it('says "Saving…" and blocks double taps while a reply is in flight', async () => {
    let finish: (value: ReturnType<typeof rsvp>) => void = () => {}
    const { user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }),
        setInviteRsvp: () => new Promise((resolve) => (finish = resolve)),
      }),
    )
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    expect(screen.getByRole('status')).toHaveTextContent('Saving…')
    expect(screen.getByRole('button', { name: 'Maybe' })).toBeDisabled()
    finish(rsvp({ status: 'going' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Maybe' })).toBeEnabled())
  })

  it('keeps the previous answer and says what went wrong when a reply fails', async () => {
    const { user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'maybe' }) }),
        setInviteRsvp: async () => {
          throw new ApiError('NETWORK', 'down', 0)
        },
      }),
    )
    await user.click(await screen.findByRole('button', { name: "I'm going" }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server. Check your connection and try again.")
    expect(pressed()).toEqual(['Maybe'])
  })

  it('explains a dead link and offers no reply form', async () => {
    open(
      fakeApi({
        getInvite: async () => {
          throw new ApiError('NOT_FOUND', 'Invite not found.', 404)
        },
      }),
    )
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent("This invite link doesn't work anymore")
    expect(screen.getByText(/ask the host for a new one/i)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Will you come?' })).not.toBeInTheDocument()
  })

  it('offers to try again when the server could not be reached', async () => {
    let attempts = 0
    const { user } = open(
      fakeApi({
        getInvite: async () => {
          if (attempts++ === 0) throw new ApiError('NETWORK', 'down', 0)
          return inviteLink({ event: eventRow({ title: 'Launch party' }) })
        },
      }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
  })

  it('puts the event name in the tab title', async () => {
    open(fakeApi({ getInvite: async () => inviteLink({ event: eventRow({ title: 'Launch party' }) }) }))
    await screen.findByRole('heading', { level: 1 })
    expect(document.title).toContain('Launch party')
  })

  it('has no accessibility violations before and after replying', async () => {
    const { container, user } = open(
      fakeApi({
        getInvite: async () => inviteLink({ rsvp: rsvp({ status: 'pending', name: null }) }),
        setInviteRsvp: async () => rsvp({ status: 'waitlisted' }),
      }),
    )
    await screen.findByRole('heading', { level: 1 })
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: "I'm going" }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('waitlist'))
    expect(await axe(container)).toHaveNoViolations()
  })
})
