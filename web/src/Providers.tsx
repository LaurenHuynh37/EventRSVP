import type { ReactNode } from 'react'
import { ApiContext } from './api/apiContext'
import type { Api } from './api/types'
import { SessionProvider } from './auth/session'
import type { Auth } from './auth/types'

// Hands the two outside-world dependencies to every screen. main.tsx passes the
// real ones; tests pass scripted stand-ins.
export function Providers({ api, auth, children }: { api: Api; auth: Auth; children: ReactNode }) {
  return (
    <ApiContext.Provider value={api}>
      <SessionProvider auth={auth}>{children}</SessionProvider>
    </ApiContext.Provider>
  )
}
