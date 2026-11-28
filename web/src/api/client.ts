// The real API client: the only place that knows URLs, verbs and headers.
// Screens never call fetch; they are handed an `Api` (see types.ts).

import { ApiError } from './errors'
import type { Api, EventListItem, Guest, InviteLink, PublicConfig, Reply, Rsvp } from './types'
import type { EventRow } from './types'

type FetchFn = typeof fetch

interface Options {
  fetchFn?: FetchFn
  // The Supabase access token of whoever is logged in, or null.
  getToken: () => string | null | Promise<string | null>
  // Called when the server says the login is no longer valid (so the app can sign out).
  onUnauthorized?: () => void
}

interface RequestOptions {
  body?: unknown
  token?: string
}

async function send<T>(fetchFn: FetchFn, method: string, path: string, { body, token }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let response: Response
  try {
    response = await fetchFn(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new ApiError('NETWORK', error instanceof Error ? error.message : 'Network error', 0)
  }

  if (response.status === 204) return undefined as T

  const text = await response.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    data = undefined
  }

  if (response.ok) return data as T

  const serverError = (data as { error?: { code?: string; message?: string } } | undefined)?.error
  if (serverError?.code) throw new ApiError(serverError.code, serverError.message ?? '', response.status)
  throw new ApiError('SERVER_ERROR', text.slice(0, 200), response.status)
}

const plainFetch: FetchFn = (url, init) => fetch(url, init)

// What the browser needs to log in. Public, and needed before anyone is logged in.
export function fetchConfig(fetchFn: FetchFn = plainFetch): Promise<PublicConfig> {
  return send<PublicConfig>(fetchFn, 'GET', '/api/config')
}

export function createApiClient({ fetchFn = plainFetch, getToken, onUnauthorized }: Options): Api {
  // A call that needs a login. With no token it fails here, without a request.
  async function asUser<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await getToken()
    if (!token) throw new ApiError('UNAUTHORIZED', 'Log in to continue.', 401)
    try {
      return await send<T>(fetchFn, method, path, { body, token })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNAUTHORIZED') onUnauthorized?.()
      throw error
    }
  }

  // A call made through an invite link: the secret in the URL is the
  // credential, so a login token is deliberately never attached.
  const asGuest = <T>(method: string, path: string, body?: unknown) => send<T>(fetchFn, method, path, { body })

  const id = encodeURIComponent

  return {
    async listEvents() {
      return (await asUser<{ events: EventListItem[] }>('GET', '/api/events')).events
    },
    getEvent: (eventId) => asUser<EventRow>('GET', `/api/events/${id(eventId)}`),
    createEvent: (fields) => asUser<EventRow>('POST', '/api/events', fields),
    updateEvent: (eventId, fields) => asUser<EventRow>('PATCH', `/api/events/${id(eventId)}`, fields),
    deleteEvent: (eventId) => asUser<void>('DELETE', `/api/events/${id(eventId)}`),
    async listGuests(eventId) {
      return (await asUser<{ invites: Guest[] }>('GET', `/api/events/${id(eventId)}/invites`)).invites
    },
    inviteGuest: (eventId, email) => asUser<Guest>('POST', `/api/events/${id(eventId)}/invites`, { email }),
    revokeInvite: (eventId, attendeeId) =>
      asUser<void>('DELETE', `/api/events/${id(eventId)}/invites/${id(attendeeId)}`),
    getMyRsvp: (eventId) => asUser<Rsvp>('GET', `/api/events/${id(eventId)}/rsvp`),
    setMyRsvp: (eventId, reply: Reply) => asUser<Rsvp>('PUT', `/api/events/${id(eventId)}/rsvp`, { status: reply }),
    getInvite: (token) => asGuest<InviteLink>('GET', `/api/invites/${id(token)}`),
    setInviteRsvp: (token, reply, name) =>
      asGuest<Rsvp>('PUT', `/api/invites/${id(token)}/rsvp`, name === undefined ? { status: reply } : { status: reply, name }),
  }
}
