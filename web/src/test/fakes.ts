// Scripted stand-ins for the two things screens depend on. They hold NO
// business logic -- who gets a seat is the server's job and is proven there.
// A fake just returns what a test tells it to and records what it was asked,
// so screen tests check two things: what is shown for a given response, and
// what request goes out.

import { vi, type Mock } from 'vitest'
import type { Auth, Session } from '../auth/types'
import type { Api } from '../api/types'

const API_METHODS: (keyof Api)[] = [
  'listEvents', 'getEvent', 'createEvent', 'updateEvent', 'deleteEvent', 'listGuests',
  'inviteGuest', 'revokeInvite', 'getMyRsvp', 'setMyRsvp', 'getInvite', 'setInviteRsvp',
]

export type FakeApi = { [K in keyof Api]: Mock<Api[K]> }

// Any method a test did not script throws, so a screen that makes a request
// the test did not expect fails loudly instead of quietly getting `undefined`.
export function fakeApi(scripted: Partial<Api> = {}): FakeApi {
  const api = {} as Record<string, Mock>
  for (const name of API_METHODS) {
    api[name] = vi.fn((scripted[name] as ((...args: unknown[]) => unknown) | undefined) ?? (() => {
      throw new Error(`Unexpected call: api.${name}()`)
    }))
  }
  return api as unknown as FakeApi
}

export const session = (over: Partial<Session> = {}): Session => ({
  accessToken: 'token-alice', userId: 'alice-id', email: 'alice@example.com', ...over,
})

export interface FakeAuth extends Auth {
  signIn: Mock<Auth['signIn']>
  signUp: Mock<Auth['signUp']>
  signOut: Mock<Auth['signOut']>
  // Test-only: pretend the login changed (e.g. the token expired).
  emit(session: Session | null): void
}

export function fakeAuth(initial: Session | null = null, scripted: Partial<Auth> = {}): FakeAuth {
  let current = initial
  const listeners = new Set<(s: Session | null) => void>()
  const emit = (next: Session | null) => {
    current = next
    listeners.forEach((listener) => listener(next))
  }
  return {
    getSession: async () => current,
    onChange: (callback) => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
    signIn: vi.fn(scripted.signIn ?? (async () => emit(session()))),
    // By default signing up logs you straight in (email confirmation off), like the real thing.
    signUp: vi.fn(scripted.signUp ?? (async () => {
      emit(session())
      return { needsConfirmation: false }
    })),
    signOut: vi.fn(scripted.signOut ?? (async () => emit(null))),
    emit,
  }
}
