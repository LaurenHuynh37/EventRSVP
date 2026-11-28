import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useApi } from '../api/apiContext'
import { describeError } from '../api/errors'
import type { EventListItem } from '../api/types'
import { Layout } from '../components/Layout'
import { StatusBadge } from '../components/StatusBadge'
import { dayParts, formatEventTime } from '../domain/dates'
import { seatingLayout } from '../domain/seating'

type Load = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; events: EventListItem[] }

const byStart = (a: EventListItem, b: EventListItem) => a.startsAt.localeCompare(b.startsAt)

function Agenda({ label, events }: { label: string; events: EventListItem[] }) {
  return (
    <ul className="agenda" aria-label={label}>
      {events.map((event) => {
        const { weekday, day, month } = dayParts(event.startsAt)
        return (
          <li key={event.id} className="agenda__item">
            <div className="agenda__date" aria-hidden="true">
              <span>{weekday}</span>
              <strong>{day}</strong>
              <span>{month}</span>
            </div>
            <div className="agenda__body">
              <h3 className="agenda__title">
                <Link to={`/events/${event.id}`}>{event.title}</Link>
              </h3>
              <p>
                <time dateTime={event.startsAt}>{formatEventTime(event.startsAt)}</time>
              </p>
              {event.location && <p>{event.location}</p>}
              {event.role === 'host' ? (
                <p className="agenda__role">
                  <span>You're hosting</span>
                  <span>{seatingLayout(event.capacity, event.counts).summary}</span>
                </p>
              ) : (
                <p className="agenda__role">
                  <span>You're invited</span>
                  <StatusBadge status={event.myStatus} />
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function EventsPage() {
  const api = useApi()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [now] = useState(() => new Date().toISOString())

  useEffect(() => {
    let active = true
    api.listEvents().then(
      (events) => {
        if (active) setLoad({ kind: 'ready', events })
      },
      (error: unknown) => {
        if (active) setLoad({ kind: 'error', message: describeError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [api, attempt])

  useEffect(() => {
    document.title = 'Your events – RSVP'
  }, [])

  const retry = () => {
    setLoad({ kind: 'loading' })
    setAttempt((count) => count + 1)
  }
  const events = load.kind === 'ready' ? load.events : []
  const upcoming = events.filter((e) => e.startsAt >= now).sort(byStart)
  const past = events.filter((e) => e.startsAt < now).sort(byStart).reverse()

  return (
    <Layout width="wide">
      <div className="page-head">
        <h1 className="title">Your events</h1>
        <Link to="/events/new" className="button button--primary">
          New event
        </Link>
      </div>

      {load.kind === 'loading' && <p role="status">Loading events…</p>}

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

      {load.kind === 'ready' && events.length === 0 && (
        <p className="empty">
          No events yet. Create one to start inviting people. <Link to="/events/new">Create an event</Link>
        </p>
      )}

      {upcoming.length > 0 && (
        <section>
          <h2 className="section-title">Upcoming</h2>
          <Agenda label="Upcoming events" events={upcoming} />
        </section>
      )}
      {past.length > 0 && (
        <section>
          <h2 className="section-title">Past</h2>
          <Agenda label="Past events" events={past} />
        </section>
      )}
    </Layout>
  )
}
