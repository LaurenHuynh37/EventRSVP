import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { ApiError } from '../api/errors'
import { fakeApi, fakeAuth, session } from '../test/fakes'
import { eventRow } from '../test/fixtures'
import { currentPath, renderApp } from '../test/renderApp'

const waitForPath = (path: string) => waitFor(() => expect(currentPath()).toBe(path))

const open = (api = fakeApi({ createEvent: async () => eventRow({ id: 'e1' }), listEvents: async () => [], getEvent: () => new Promise(() => {}) })) =>
  renderApp('/events/new', { api, auth: fakeAuth(session()) })

async function fillValid(user: ReturnType<typeof renderApp>['user'], over: { capacity?: string } = {}) {
  await user.type(await screen.findByLabelText('Title'), 'Launch party')
  await user.type(screen.getByLabelText('Starts'), '2099-12-01T18:00')
  await user.type(screen.getByLabelText('Location'), 'HQ')
  await user.type(screen.getByLabelText('Description'), 'Cake at 7.')
  if (over.capacity) await user.type(screen.getByLabelText('Capacity'), over.capacity)
}

describe('new event page', () => {
  it('needs a login', async () => {
    renderApp('/events/new', { auth: fakeAuth(null) })
    await screen.findByRole('heading', { name: 'Log in' })
    expect(currentPath()).toBe('/login?next=%2Fevents%2Fnew')
  })

  it('has labelled fields, and says blank capacity means no limit', async () => {
    open()
    expect(await screen.findByRole('heading', { level: 1, name: 'New event' })).toBeInTheDocument()
    for (const label of ['Title', 'Starts', 'Time zone', 'Location', 'Description', 'Capacity']) {
      expect(screen.getByLabelText(label)).toBeInTheDocument()
    }
    expect(screen.getByLabelText('Starts')).toHaveAttribute('type', 'datetime-local')
    expect(screen.getByText('Leave blank for no limit.')).toBeInTheDocument()
  })

  it('asks which time zone the event is in, starting from a guess at the device’s', async () => {
    open()
    const zone = await screen.findByLabelText('Time zone')
    expect(zone.tagName).toBe('SELECT')
    expect(zone).toHaveValue('UTC') // tests run with the viewer in UTC
    expect(screen.getByText(/guessed this from your device/i)).toBeInTheDocument()
    expect(screen.getByText(/everyone who gets an invite also sees the time in their own time zone/i)).toBeInTheDocument()
    expect(zone.querySelectorAll('option').length).toBeGreaterThan(300)
  })

  it('labels each zone with its offset so the right one is easy to find', async () => {
    open()
    const option = (await screen.findByRole('option', { name: /^Asia\/Tokyo \(GMT\+9\)$/ })) as HTMLOptionElement
    expect(option.value).toBe('Asia/Tokyo')
  })

  it('reads the start time in the zone you chose, not the browser’s', async () => {
    const { api, user } = open()
    await fillValid(user)
    await user.selectOptions(screen.getByLabelText('Time zone'), 'Asia/Tokyo')
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    const sent = api.createEvent.mock.calls[0][0]
    expect(sent.timeZone).toBe('Asia/Tokyo')
    expect(sent.startsAt).toBe('2099-12-01T09:00:00.000Z') // 18:00 in Tokyo is 09:00 UTC
  })

  it('sends the guessed zone when you leave it alone', async () => {
    const { api, user } = open()
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(api.createEvent.mock.calls[0][0].timeZone).toBe('UTC')
  })

  it('refuses an event in the past, and sends nothing', async () => {
    const { api, user } = open()
    await fillValid(user)
    await user.clear(screen.getByLabelText('Starts'))
    await user.type(screen.getByLabelText('Starts'), '1998-05-04T10:00')
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('Choose a time in the future.')).toBeInTheDocument()
    expect(screen.getByLabelText('Starts')).toHaveAttribute('aria-invalid', 'true')
    expect(api.createEvent).not.toHaveBeenCalled()
  })

  it('explains a time that does not exist because the clocks skip forward', async () => {
    const { api, user } = open()
    await fillValid(user)
    await user.selectOptions(screen.getByLabelText('Time zone'), 'America/New_York')
    await user.clear(screen.getByLabelText('Starts'))
    await user.type(screen.getByLabelText('Starts'), '2099-03-08T02:30') // the clocks jump from 2:00 to 3:00
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText(/That time doesn't exist in America\/New York/)).toBeInTheDocument()
    expect(api.createEvent).not.toHaveBeenCalled()
  })

  it('shows the server’s refusal of the start beside the Starts field', async () => {
    const api = fakeApi({
      createEvent: async () => {
        throw new ApiError('BAD_REQUEST', 'startsAt must be in the future.', 400)
      },
    })
    const { user } = open(api)
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('startsAt must be in the future.')).toBeInTheDocument()
    expect(screen.getByLabelText('Starts')).toHaveAttribute('aria-invalid', 'true')
  })

  it('checks the form before sending anything', async () => {
    const { api, user } = open()
    await user.click(await screen.findByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('Add a title.')).toBeInTheDocument()
    expect(screen.getByText('Choose when it starts.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true')
    expect(api.createEvent).not.toHaveBeenCalled()
  })

  it('rejects a capacity that is not a whole number of 1 or more', async () => {
    const { api, user } = open()
    await fillValid(user, { capacity: '0' })
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText(/whole number of 1 or more/)).toBeInTheDocument()
    expect(api.createEvent).not.toHaveBeenCalled()
  })

  it('creates the event and opens its page', async () => {
    const { api, user } = open()
    await fillValid(user, { capacity: '8' })
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(api.createEvent).toHaveBeenCalledOnce()
    const sent = api.createEvent.mock.calls[0][0]
    expect(sent).toMatchObject({ title: 'Launch party', location: 'HQ', description: 'Cake at 7.', capacity: 8 })
    expect(sent.startsAt).toMatch(/(Z|[+-]\d{2}:\d{2})$/) // the server requires a timezone
    await waitForPath('/events/e1')
  })

  it('sends null when capacity is blank', async () => {
    const { api, user } = open()
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(api.createEvent.mock.calls[0][0].capacity).toBeNull()
  })

  it('shows "Creating event…" and blocks a second submit while waiting', async () => {
    let finish: (e: ReturnType<typeof eventRow>) => void = () => {}
    const { api, user } = open(fakeApi({ createEvent: () => new Promise((resolve) => (finish = resolve)), getEvent: () => new Promise(() => {}) }))
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(screen.getByRole('button', { name: 'Creating event…' })).toBeDisabled()
    finish(eventRow({ id: 'e9' }))
    await waitForPath('/events/e9')
    expect(api.createEvent).toHaveBeenCalledOnce()
  })

  it('puts a server complaint next to the field it is about', async () => {
    const api = fakeApi({
      createEvent: async () => {
        throw new ApiError('BAD_REQUEST', 'title must be 200 characters or fewer.', 400)
      },
    })
    const { user } = open(api)
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByText('title must be 200 characters or fewer.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('button', { name: 'Create event' })).toBeEnabled()
    expect(currentPath()).toBe('/events/new')
  })

  it('shows other failures as an alert and keeps what was typed', async () => {
    const api = fakeApi({
      createEvent: async () => {
        throw new ApiError('NETWORK', 'down', 0)
      },
    })
    const { user } = open(api)
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    expect(screen.getByLabelText('Title')).toHaveValue('Launch party')
  })

  it('lets you back out', async () => {
    const { user } = open()
    await user.click(await screen.findByRole('link', { name: 'Cancel' }))
    expect(currentPath()).toBe('/')
  })

  it('has no accessibility violations, including with errors showing', async () => {
    const { container, user } = open()
    await screen.findByRole('heading', { name: 'New event' })
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Create event' }))
    await screen.findByText('Add a title.')
    expect(await axe(container)).toHaveNoViolations()
  })
})
