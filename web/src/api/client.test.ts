import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './errors'
import { createApiClient, fetchConfig } from './client'

type Call = { url: string; init: RequestInit & { headers: Record<string, string> } }

// A fetch that records what was asked and answers from a queue.
function stubFetch(...answers: Array<{ status?: number; body?: unknown; raw?: string } | Error>) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: string, init: Call['init']) => {
    calls.push({ url, init })
    const next = answers.shift()
    if (next instanceof Error) throw next
    const { status = 200, body, raw } = next ?? {}
    if (status === 204) return new Response(null, { status })
    return new Response(raw ?? JSON.stringify(body ?? {}), { status, headers: { 'Content-Type': 'application/json' } })
  })
  return { fn: fn as unknown as typeof fetch, calls }
}

const withToken = (answers: Parameters<typeof stubFetch>) => {
  const stub = stubFetch(...answers)
  const client = createApiClient({ fetchFn: stub.fn, getToken: () => 'tok-123' })
  return { ...stub, client }
}

describe('logged-in calls', () => {
  it('lists events from /api/events with the bearer token', async () => {
    const { client, calls } = withToken([{ body: { events: [{ id: 'e1' }] } }])
    expect(await client.listEvents()).toEqual([{ id: 'e1' }])
    expect(calls[0].url).toBe('/api/events')
    expect(calls[0].init.method).toBe('GET')
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok-123')
  })

  it('gets one event', async () => {
    const { client, calls } = withToken([{ body: { id: 'e1' } }])
    await client.getEvent('e1')
    expect(calls[0].url).toBe('/api/events/e1')
  })

  it('creates an event with a JSON body', async () => {
    const { client, calls } = withToken([{ status: 201, body: { id: 'e1' } }])
    await client.createEvent({ title: 'Party', startsAt: '2099-12-01T18:00:00Z', timeZone: 'Europe/London', capacity: 2 })
    expect(calls[0].url).toBe('/api/events')
    expect(calls[0].init.method).toBe('POST')
    expect(calls[0].init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ title: 'Party', startsAt: '2099-12-01T18:00:00Z', timeZone: 'Europe/London', capacity: 2 })
  })

  it('updates with PATCH and deletes with DELETE (a 204 has no body)', async () => {
    const { client, calls } = withToken([{ body: { id: 'e1' } }, { status: 204 }])
    await client.updateEvent('e1', { capacity: null })
    await expect(client.deleteEvent('e1')).resolves.toBeUndefined()
    expect(calls[0].init.method).toBe('PATCH')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ capacity: null })
    expect(calls[1].init.method).toBe('DELETE')
    expect(calls[1].url).toBe('/api/events/e1')
  })

  it('reads the guest list from the invites route', async () => {
    const { client, calls } = withToken([{ body: { invites: [{ id: 'a1' }] } }])
    expect(await client.listGuests('e1')).toEqual([{ id: 'a1' }])
    expect(calls[0].url).toBe('/api/events/e1/invites')
  })

  it('invites by email and revokes by attendee id', async () => {
    const { client, calls } = withToken([{ status: 201, body: { id: 'a1' } }, { status: 204 }])
    await client.inviteGuest('e1', 'bob@example.com')
    await client.revokeInvite('e1', 'a1')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ email: 'bob@example.com' })
    expect(calls[1].url).toBe('/api/events/e1/invites/a1')
    expect(calls[1].init.method).toBe('DELETE')
  })

  it('reads and sets your own reply', async () => {
    const { client, calls } = withToken([{ body: { status: 'pending' } }, { body: { status: 'going' } }])
    await client.getMyRsvp('e1')
    await client.setMyRsvp('e1', 'yes')
    expect(calls[0].url).toBe('/api/events/e1/rsvp')
    expect(calls[1].init.method).toBe('PUT')
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ status: 'yes' })
  })

  it('escapes ids so they can never change the path', async () => {
    const { client, calls } = withToken([{ body: {} }])
    await client.getEvent('a/../b')
    expect(calls[0].url).toBe('/api/events/a%2F..%2Fb')
  })

  it('refuses to call without a login, without touching the network', async () => {
    const stub = stubFetch()
    const client = createApiClient({ fetchFn: stub.fn, getToken: () => null })
    await expect(client.listEvents()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(stub.calls).toHaveLength(0)
  })
})

describe('invite-link calls (no login)', () => {
  it('never send the login token, even when someone is logged in', async () => {
    const { client, calls } = withToken([{ body: { event: {}, rsvp: {} } }, { body: { status: 'going' } }])
    await client.getInvite('secret-token')
    await client.setInviteRsvp('secret-token', 'yes', 'Newt')
    expect(calls[0].url).toBe('/api/invites/secret-token')
    expect(calls[1].url).toBe('/api/invites/secret-token/rsvp')
    expect(calls[0].init.headers.Authorization).toBeUndefined()
    expect(calls[1].init.headers.Authorization).toBeUndefined()
  })

  it('sends the name only when there is one', async () => {
    const { client, calls } = withToken([{ body: {} }, { body: {} }])
    await client.setInviteRsvp('t', 'yes', 'Newt')
    await client.setInviteRsvp('t', 'no')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ status: 'yes', name: 'Newt' })
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ status: 'no' })
  })

  it('works with no way to log in at all', async () => {
    const stub = stubFetch({ body: { event: {}, rsvp: {} } })
    const client = createApiClient({ fetchFn: stub.fn, getToken: () => null })
    await expect(client.getInvite('t')).resolves.toBeTruthy()
  })
})

describe('errors', () => {
  it('turns the server’s error body into a typed ApiError', async () => {
    const { client } = withToken([{ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Event not found.' } } }])
    const error = await client.getEvent('e1').catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'NOT_FOUND', status: 404, message: 'Event not found.' })
  })

  it('treats a non-JSON failure page as a server error', async () => {
    const { client } = withToken([{ status: 502, raw: '<html>Bad gateway</html>' }])
    await expect(client.listEvents()).rejects.toMatchObject({ code: 'SERVER_ERROR', status: 502 })
  })

  it('reports a dead network as NETWORK', async () => {
    const stub = stubFetch(new TypeError('Failed to fetch'))
    const client = createApiClient({ fetchFn: stub.fn, getToken: () => 'tok' })
    await expect(client.listEvents()).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('tells the app when the login has expired, so it can sign out', async () => {
    const onUnauthorized = vi.fn()
    const stub = stubFetch({ status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Log in to continue.' } } })
    const client = createApiClient({ fetchFn: stub.fn, getToken: () => 'old', onUnauthorized })
    await expect(client.listEvents()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })
})

describe('fetchConfig', () => {
  it('reads the public Supabase settings, with no login', async () => {
    const stub = stubFetch({ body: { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' } })
    expect(await fetchConfig(stub.fn)).toEqual({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' })
    expect(stub.calls[0].url).toBe('/api/config')
    expect(stub.calls[0].init.headers.Authorization).toBeUndefined()
  })

  it('surfaces a misconfigured server as an error', async () => {
    const stub = stubFetch({ status: 500, body: { error: { code: 'SERVER_MISCONFIGURED', message: 'Add Supabase_URL' } } })
    await expect(fetchConfig(stub.fn)).rejects.toMatchObject({ code: 'SERVER_MISCONFIGURED' })
  })
})
