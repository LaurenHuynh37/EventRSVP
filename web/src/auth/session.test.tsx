import { describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { act } from 'react'
import { RequireAuth, SessionProvider } from './session'
import { useSession } from './sessionContext'
import { fakeAuth, session } from '../test/fakes'

function LoginSpy() {
  const location = useLocation()
  return <p>login page {location.search}</p>
}

function Whoami() {
  return <p>hello {useSession().session?.email}</p>
}

function renderAt(path: string, auth = fakeAuth()) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider auth={auth}>
        <Routes>
          <Route path="/login" element={<LoginSpy />} />
          <Route path="/events/:id" element={<RequireAuth><Whoami /></RequireAuth>} />
        </Routes>
      </SessionProvider>
    </MemoryRouter>,
  )
  return auth
}

describe('RequireAuth', () => {
  it('shows the page once the saved login has been read', async () => {
    renderAt('/events/e1', fakeAuth(session({ email: 'bob@example.com' })))
    expect(await screen.findByText('hello bob@example.com')).toBeInTheDocument()
  })

  it('shows a loading note, not the login page, while it checks for a saved login', () => {
    renderAt('/events/e1', fakeAuth(session()))
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i)
    expect(screen.queryByText(/login page/)).not.toBeInTheDocument()
  })

  it('sends a signed-out visitor to login, remembering where they were going', async () => {
    renderAt('/events/e1')
    expect(await screen.findByText(/login page/)).toHaveTextContent('?next=%2Fevents%2Fe1')
  })

  it('sends you to login the moment the login ends (for example, an expired token)', async () => {
    const auth = renderAt('/events/e1', fakeAuth(session()))
    await screen.findByText(/hello/)
    act(() => auth.emit(null))
    await waitFor(() => expect(screen.getByText(/login page/)).toBeInTheDocument())
  })
})
