// The real Auth: supabase-js, behind the small interface in types.ts.
//
// The Supabase URL and anon key are not baked into the front end. They come
// from the server (/api/config) the first time they're needed, so the one
// .env file stays the only place credentials live -- and the build never
// has the chance to pick up the service key that sits beside them.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { ApiError } from '../api/errors'
import { fetchConfig } from '../api/client'
import type { PublicConfig } from '../api/types'
import { AuthError, type Auth, type AuthErrorCode, type Session } from './types'

interface Options {
  loadConfig?: () => Promise<PublicConfig>
  createClientFn?: (url: string, anonKey: string) => SupabaseClient
}

interface SupabaseSession {
  access_token: string
  user: { id: string; email?: string }
}

function toSession(session: SupabaseSession | null | undefined): Session | null {
  if (!session) return null
  return { accessToken: session.access_token, userId: session.user.id, email: session.user.email ?? '' }
}

const CODES: Record<string, AuthErrorCode> = {
  invalid_credentials: 'INVALID_CREDENTIALS',
  email_not_confirmed: 'EMAIL_NOT_CONFIRMED',
  email_address_invalid: 'INVALID_EMAIL',
  weak_password: 'WEAK_PASSWORD',
  user_already_exists: 'ALREADY_REGISTERED',
  over_email_send_rate_limit: 'RATE_LIMITED',
  over_request_rate_limit: 'RATE_LIMITED',
}

function toAuthError(error: { code?: string; name?: string; message?: string }): AuthError {
  if (error.name === 'AuthRetryableFetchError') return new AuthError('NETWORK', error.message)
  return new AuthError((error.code && CODES[error.code]) || 'UNKNOWN', error.message)
}

export function createSupabaseAuth({
  loadConfig = () => fetchConfig(),
  createClientFn = createClient,
}: Options = {}): Auth {
  let clientPromise: Promise<SupabaseClient> | null = null

  // Built once, on first use. If the config can't be fetched, the next call tries again.
  function getClient(): Promise<SupabaseClient> {
    if (!clientPromise) {
      clientPromise = loadConfig().then((config) => createClientFn(config.supabaseUrl, config.supabaseAnonKey))
      clientPromise.catch(() => {
        clientPromise = null
      })
    }
    return clientPromise
  }

  async function withClient<T>(run: (client: SupabaseClient) => Promise<T>): Promise<T> {
    let client: SupabaseClient
    try {
      client = await getClient()
    } catch (error) {
      throw new AuthError(error instanceof ApiError && error.code === 'NETWORK' ? 'NETWORK' : 'UNKNOWN')
    }
    return run(client)
  }

  return {
    getSession: () =>
      withClient(async (client) => toSession((await client.auth.getSession()).data.session as SupabaseSession | null)),

    onChange(callback) {
      let cancelled = false
      let stop = () => {}
      getClient()
        .then((client) => {
          if (cancelled) return
          const { data } = client.auth.onAuthStateChange((_event, session) =>
            callback(toSession(session as SupabaseSession | null)),
          )
          stop = () => data.subscription.unsubscribe()
        })
        .catch(() => {})
      return () => {
        cancelled = true
        stop()
      }
    },

    signIn: (email, password) =>
      withClient(async (client) => {
        const { error } = await client.auth.signInWithPassword({ email, password })
        if (error) throw toAuthError(error)
      }),

    signUp: (email, password) =>
      withClient(async (client) => {
        const { data, error } = await client.auth.signUp({ email, password })
        if (error) throw toAuthError(error)
        // With email confirmation on, Supabase hides "already registered" by
        // returning a user with no identities instead of an error.
        if (data.user?.identities?.length === 0) throw new AuthError('ALREADY_REGISTERED')
        return { needsConfirmation: !data.session }
      }),

    signOut: () =>
      withClient(async (client) => {
        await client.auth.signOut()
      }),
  }
}
