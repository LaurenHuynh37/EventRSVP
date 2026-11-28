import { createContext, useContext } from 'react'
import type { Auth, Session } from './types'

export interface SessionValue {
  session: Session | null
  // True until the saved login (if any) has been read, so a page doesn't flash "log in" first.
  loading: boolean
  auth: Auth
}

export const SessionContext = createContext<SessionValue | null>(null)

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside <SessionProvider>')
  return value
}
