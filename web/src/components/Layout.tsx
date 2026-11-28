import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useSession } from '../auth/sessionContext'

interface Props {
  children: ReactNode
  // narrow: a single column for guests on a phone. wide: the host's two-column pages.
  width?: 'narrow' | 'wide'
  // Hide the account controls (the invite-link page has no concept of an account).
  bare?: boolean
}

export function Layout({ children, width = 'narrow', bare = false }: Props) {
  const { session, auth } = useSession()
  return (
    <>
      <header className="site-header">
        <div className={`site-header__inner page--${width}`}>
          <Link to="/" className="brand">
            RSVP
          </Link>
          {!bare && session && (
            <div className="site-header__account">
              <span className="site-header__email">{session.email}</span>
              <button type="button" className="button button--quiet" onClick={() => void auth.signOut()}>
                Log out
              </button>
            </div>
          )}
        </div>
      </header>
      <main className={`page page--${width}`}>{children}</main>
    </>
  )
}
