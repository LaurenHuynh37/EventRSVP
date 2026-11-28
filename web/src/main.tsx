import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import '@fontsource/gloock/400.css'
import '@fontsource/atkinson-hyperlegible-next/400.css'
import '@fontsource/atkinson-hyperlegible-next/600.css'
import '@fontsource/atkinson-hyperlegible-next/700.css'
import './styles.css'
import { AppRoutes } from './App'
import { createApiClient } from './api/client'
import { createSupabaseAuth } from './auth/authClient'
import { Providers } from './Providers'

// The real services. Tests build the same tree with scripted stand-ins instead.
const auth = createSupabaseAuth()
const api = createApiClient({
  getToken: async () => (await auth.getSession().catch(() => null))?.accessToken ?? null,
  // The server says the login is no longer valid: sign out, and the route guard sends you to /login.
  onUnauthorized: () => {
    void auth.signOut().catch(() => {})
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Providers api={api} auth={auth}>
        <AppRoutes />
      </Providers>
    </BrowserRouter>
  </StrictMode>,
)
