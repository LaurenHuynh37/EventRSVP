import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from '../App'
import { Providers } from '../Providers'
import { LocationProbe } from './LocationProbe'
import { fakeApi, fakeAuth, type FakeApi, type FakeAuth } from './fakes'

// Mounts the whole app at a URL with a scripted Api and Auth -- the same
// pieces main.tsx wires to the real server, so a page is tested as a user meets it.
export function renderApp(route: string, services: { api?: FakeApi; auth?: FakeAuth } = {}) {
  const api = services.api ?? fakeApi()
  const auth = services.auth ?? fakeAuth()
  const user = userEvent.setup()
  const utils = render(
    <MemoryRouter initialEntries={[route]}>
      <Providers api={api} auth={auth}>
        <AppRoutes />
        <LocationProbe />
      </Providers>
    </MemoryRouter>,
  )
  return { ...utils, api, auth, user }
}

export const currentPath = () => document.querySelector('[data-testid="location"]')?.textContent
