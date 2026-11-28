import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/errors'
import { createSupabaseAuth } from './authClient'
import { AuthError, type Session } from './types'
import { describeAuthError } from './errors'

const CONFIG = { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon-key' }
const supaSession = { access_token: 'tok', user: { id: 'u1', email: 'a@example.com' } }
const appSession: Session = { accessToken: 'tok', userId: 'u1', email: 'a@example.com' }

// A stand-in for the supabase-js client: just the five calls we use.
function fakeSupabase(over: Record<string, unknown> = {}) {
  let listener: ((event: string, session: unknown) => void) | undefined
  const unsubscribe = vi.fn()
  const auth = {
    signInWithPassword: vi.fn(async () => ({ data: {}, error: null })),
    signUp: vi.fn(async () => ({ data: { user: { identities: [{}] }, session: supaSession }, error: null })),
    signOut: vi.fn(async () => ({ error: null })),
    getSession: vi.fn(async () => ({ data: { session: supaSession } })),
    onAuthStateChange: vi.fn((cb: typeof listener) => {
      listener = cb
      return { data: { subscription: { unsubscribe } } }
    }),
    ...over,
  }
  return { client: { auth }, auth, unsubscribe, fire: (s: unknown) => listener?.('SIGNED_IN', s) }
}

function build(supa = fakeSupabase()) {
  const loadConfig = vi.fn(async () => CONFIG)
  const createClientFn = vi.fn(() => supa.client)
  const auth = createSupabaseAuth({ loadConfig, createClientFn: createClientFn as never })
  return { auth, loadConfig, createClientFn, supa }
}

describe('setup', () => {
  it('fetches the public config once and builds one client, however many calls follow', async () => {
    const { auth, loadConfig, createClientFn } = build()
    await auth.getSession()
    await auth.getSession()
    await auth.signOut()
    expect(loadConfig).toHaveBeenCalledTimes(1)
    expect(createClientFn).toHaveBeenCalledTimes(1)
    expect(createClientFn).toHaveBeenCalledWith('https://x.supabase.co', 'anon-key')
  })

  it('tries again next time if the config could not be fetched', async () => {
    const loadConfig = vi.fn().mockRejectedValueOnce(new ApiError('NETWORK', 'down', 0)).mockResolvedValue(CONFIG)
    const supa = fakeSupabase()
    const auth = createSupabaseAuth({ loadConfig, createClientFn: (() => supa.client) as never })
    await expect(auth.getSession()).rejects.toMatchObject({ code: 'NETWORK' })
    await expect(auth.getSession()).resolves.toEqual(appSession)
  })
})

describe('getSession', () => {
  it('maps a Supabase session to ours', async () => {
    expect(await build().auth.getSession()).toEqual(appSession)
  })

  it('is null when nobody is logged in', async () => {
    const supa = fakeSupabase({ getSession: vi.fn(async () => ({ data: { session: null } })) })
    expect(await build(supa).auth.getSession()).toBeNull()
  })
})

describe('signIn', () => {
  it('sends the email and password', async () => {
    const { auth, supa } = build()
    await auth.signIn('a@example.com', 'pw')
    expect(supa.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@example.com', password: 'pw' })
  })

  it.each([
    ['invalid_credentials', 'INVALID_CREDENTIALS'],
    ['email_not_confirmed', 'EMAIL_NOT_CONFIRMED'],
    ['over_request_rate_limit', 'RATE_LIMITED'],
    ['something_new', 'UNKNOWN'],
  ])('turns Supabase error %s into %s', async (supabaseCode, ours) => {
    const supa = fakeSupabase({
      signInWithPassword: vi.fn(async () => ({ data: {}, error: { code: supabaseCode, message: 'x' } })),
    })
    await expect(build(supa).auth.signIn('a@example.com', 'pw')).rejects.toMatchObject({ code: ours })
  })

  it('reports a dead network as NETWORK', async () => {
    const supa = fakeSupabase({
      signInWithPassword: vi.fn(async () => ({ data: {}, error: { name: 'AuthRetryableFetchError', message: 'x' } })),
    })
    await expect(build(supa).auth.signIn('a@example.com', 'pw')).rejects.toMatchObject({ code: 'NETWORK' })
  })
})

describe('signUp', () => {
  it('says no confirmation is needed when the project logs you straight in', async () => {
    expect(await build().auth.signUp('a@example.com', 'pw')).toEqual({ needsConfirmation: false })
  })

  it('says confirmation is needed when no session comes back (email confirmation is on)', async () => {
    const supa = fakeSupabase({
      signUp: vi.fn(async () => ({ data: { user: { identities: [{}] }, session: null }, error: null })),
    })
    expect(await build(supa).auth.signUp('a@example.com', 'pw')).toEqual({ needsConfirmation: true })
  })

  it('spots an already-registered address (Supabase hides it behind an empty identities list)', async () => {
    const supa = fakeSupabase({
      signUp: vi.fn(async () => ({ data: { user: { identities: [] }, session: null }, error: null })),
    })
    await expect(build(supa).auth.signUp('a@example.com', 'pw')).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' })
  })

  it('turns a refused address (for example a reserved test domain) into INVALID_EMAIL', async () => {
    const supa = fakeSupabase({
      signUp: vi.fn(async () => ({ data: {}, error: { code: 'email_address_invalid', message: 'x' } })),
    })
    await expect(build(supa).auth.signUp('a@example.com', 'pw')).rejects.toMatchObject({ code: 'INVALID_EMAIL' })
  })

  it('turns a weak-password error into WEAK_PASSWORD', async () => {
    const supa = fakeSupabase({
      signUp: vi.fn(async () => ({ data: {}, error: { code: 'weak_password', message: 'x' } })),
    })
    await expect(build(supa).auth.signUp('a@example.com', 'pw')).rejects.toMatchObject({ code: 'WEAK_PASSWORD' })
  })
})

describe('signOut and onChange', () => {
  it('signs out of Supabase', async () => {
    const { auth, supa } = build()
    await auth.signOut()
    expect(supa.auth.signOut).toHaveBeenCalled()
  })

  it('reports login changes in our own session shape, and stops when unsubscribed', async () => {
    const { auth, supa } = build()
    const seen: (Session | null)[] = []
    const stop = auth.onChange((s) => seen.push(s))
    await vi.waitFor(() => expect(supa.auth.onAuthStateChange).toHaveBeenCalled())
    supa.fire(supaSession)
    supa.fire(null)
    expect(seen).toEqual([appSession, null])
    stop()
    expect(supa.unsubscribe).toHaveBeenCalled()
  })

  it('does not subscribe at all if unsubscribed before the client was ready', async () => {
    const { auth, supa } = build()
    auth.onChange(() => {})()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(supa.auth.onAuthStateChange).not.toHaveBeenCalled()
  })
})

describe('describeAuthError', () => {
  it('has a plain, specific message for each failure', () => {
    expect(describeAuthError(new AuthError('INVALID_CREDENTIALS'))).toMatch(/email and password don't match/i)
    expect(describeAuthError(new AuthError('EMAIL_NOT_CONFIRMED'))).toMatch(/confirm your email/i)
    expect(describeAuthError(new AuthError('WEAK_PASSWORD'))).toMatch(/password/i)
    expect(describeAuthError(new AuthError('ALREADY_REGISTERED'))).toMatch(/already has an account/i)
    expect(describeAuthError(new AuthError('RATE_LIMITED'))).toMatch(/wait/i)
    expect(describeAuthError(new AuthError('INVALID_EMAIL'))).toMatch(/email address isn't accepted/i)
    expect(describeAuthError(new AuthError('NETWORK'))).toMatch(/can't reach the server/i)
  })

  it('does not leak details for anything unexpected', () => {
    expect(describeAuthError(new AuthError('UNKNOWN', 'secret internals'))).not.toMatch(/secret/)
    expect(describeAuthError(new Error('boom'))).toMatch(/something went wrong/i)
  })
})
