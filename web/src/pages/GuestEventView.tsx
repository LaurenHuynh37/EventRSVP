import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useApi } from '../api/apiContext'
import { ApiError, describeError } from '../api/errors'
import type { EventRow, Reply, Rsvp } from '../api/types'
import { EventDetails } from '../components/EventDetails'
import { EventUnavailable } from '../components/EventUnavailable'
import { Layout } from '../components/Layout'
import { ReplyCard } from '../components/ReplyCard'

type Load = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error'; message: string } | { kind: 'ready'; rsvp: Rsvp }

// What an invited, logged-in user sees: the event and their own reply. Nothing
// about other guests -- the guest list is the host's alone, and this page never asks for it.
export function GuestEventView({ event }: { event: EventRow }) {
  const api = useApi()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    api.getMyRsvp(event.id).then(
      (rsvp) => {
        if (active) setLoad({ kind: 'ready', rsvp })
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
  }, [api, event.id, attempt])

  const retry = () => {
    setLoad({ kind: 'loading' })
    setAttempt((count) => count + 1)
  }
  useEffect(() => {
    document.title = `${event.title} – RSVP`
  }, [event.title])

  async function reply(answer: Reply) {
    setSaving(true)
    setSaveError(null)
    try {
      const rsvp = await api.setMyRsvp(event.id, answer)
      setLoad({ kind: 'ready', rsvp })
    } catch (error) {
      setSaveError(describeError(error))
    } finally {
      setSaving(false)
    }
  }

  if (load.kind === 'missing') {
    return (
      <Layout>
        <EventUnavailable />
      </Layout>
    )
  }

  return (
    <Layout>
      <EventDetails event={event} />
      {load.kind === 'loading' && <p role="status">Loading your reply…</p>}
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
      {load.kind === 'ready' && (
        <>
          <ReplyCard status={load.rsvp.status} saving={saving} onReply={reply} />
          {saveError && (
            <p role="alert" className="error-note">
              {saveError}
            </p>
          )}
        </>
      )}
      <p className="fine-print">
        <Link to="/">Your events</Link>
      </p>
    </Layout>
  )
}
