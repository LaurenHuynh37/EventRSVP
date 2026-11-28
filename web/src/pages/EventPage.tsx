import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useApi } from '../api/apiContext'
import { ApiError, describeError } from '../api/errors'
import type { EventRow } from '../api/types'
import { useSession } from '../auth/sessionContext'
import { EventUnavailable } from '../components/EventUnavailable'
import { Layout } from '../components/Layout'
import { GuestEventView } from './GuestEventView'
import { HostEventView } from './HostEventView'

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; event: EventRow }

// /events/:id. Loads the event, then shows the host's page to its host and
// the guest's page to everyone else the server let through. The server is the
// real gatekeeper (a stranger never gets the event at all); this only picks the view.
export function EventPage() {
  const { id = '' } = useParams()
  // Keyed by id so moving to another event never shows the previous one's page.
  return <EventLoader key={id} id={id} />
}

function EventLoader({ id }: { id: string }) {
  const api = useApi()
  const { session } = useSession()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    api.getEvent(id).then(
      (event) => {
        if (active) setLoad({ kind: 'ready', event })
      },
      (error: unknown) => {
        if (!active) return
        setLoad(
          error instanceof ApiError && error.code === 'NOT_FOUND'
            ? { kind: 'missing' }
            : { kind: 'error', message: describeError(error) },
        )
      },
    )
    return () => {
      active = false
    }
  }, [api, id, attempt])

  const retry = () => {
    setLoad({ kind: 'loading' })
    setAttempt((count) => count + 1)
  }

  if (load.kind === 'ready') {
    return load.event.hostId === session?.userId ? (
      <HostEventView event={load.event} onEventChanged={(event) => setLoad({ kind: 'ready', event })} />
    ) : (
      <GuestEventView event={load.event} />
    )
  }

  return (
    <Layout>
      {load.kind === 'loading' && <p role="status">Loading event…</p>}
      {load.kind === 'missing' && <EventUnavailable />}
      {load.kind === 'error' && (
        <>
          <p role="alert" className="error-note">
            {load.message}
          </p>
          <button type="button" className="button" onClick={retry}>
            Try again
          </button>
        </>
      )}
    </Layout>
  )
}
