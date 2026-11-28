import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { loginUrl } from '../domain/redirect'
import { SessionContext, useSession } from './sessionContext'
import type { Auth, Session } from './types'

export function SessionProvider({ auth, children }: { auth: Auth; children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    auth
      .getSession()
      .then((saved) => {
        if (active) setSession(saved)
      })
      .catch(() => {}) // can't reach the server: treat as signed out; logging in will say why
      .finally(() => {
        if (active) setLoading(false)
      })
    // Fires on sign-in, sign-out and an expired token alike.
    const stop = auth.onChange((next) => {
      setSession(next)
      setLoading(false)
    })
    return () => {
      active = false
      stop()
    }
  }, [auth])

  return <SessionContext.Provider value={{ session, loading, auth }}>{children}</SessionContext.Provider>
}

// Wraps a page that needs a login. Signed-out visitors go to /login and come back afterwards.
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession()
  const location = useLocation()
  if (loading) return <p role="status">Loading…</p>
  if (!session) return <Navigate to={loginUrl(location.pathname, location.search)} replace />
  return <>{children}</>
}
