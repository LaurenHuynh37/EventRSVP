import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useApi } from '../api/apiContext'
import { describeError } from '../api/errors'
import type { EventRow, Guest } from '../api/types'
import { ConfirmAction } from '../components/ConfirmAction'
import { CopyLinkButton } from '../components/CopyLinkButton'
import { EventDetails } from '../components/EventDetails'
import { EventForm } from '../components/EventForm'
import { FormField } from '../components/FormField'
import { Layout } from '../components/Layout'
import { SeatingPlan } from '../components/SeatingPlan'
import { StatusBadge } from '../components/StatusBadge'
import { isValidEmail } from '../domain/email'
import { eventToForm } from '../domain/eventForm'
import { countGuests } from '../domain/seating'

type GuestsLoad = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; guests: Guest[] }

function InviteForm({ onInvite }: { onInvite: (email: string) => Promise<Guest> }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSentTo(null)
    if (!isValidEmail(email)) return setError('Enter a valid email address.')
    setError(undefined)
    setBusy(true)
    try {
      const guest = await onInvite(email.trim())
      setSentTo(guest.email)
      setEmail('')
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form invite-form" onSubmit={submit} noValidate>
      <FormField
        label="Email to invite"
        type="email"
        autoComplete="off"
        value={email}
        error={error}
        onChange={(event) => setEmail(event.target.value)}
      />
      <button type="submit" className="button button--primary" disabled={busy}>
        {busy ? 'Sending…' : 'Send invite'}
      </button>
      {sentTo && <p role="status">{`Invite sent to ${sentTo}. Copy their link below to share it.`}</p>}
    </form>
  )
}

// The host's page: details, the seating plan, the guest list, and inviting.
export function HostEventView({ event, onEventChanged }: { event: EventRow; onEventChanged: (event: EventRow) => void }) {
  const api = useApi()
  const navigate = useNavigate()
  const [guests, setGuests] = useState<GuestsLoad>({ kind: 'loading' })
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let active = true
    api.listGuests(event.id).then(
      (list) => {
        if (active) setGuests({ kind: 'ready', guests: list })
      },
      (error: unknown) => {
        if (active) setGuests({ kind: 'error', message: describeError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [api, event.id, reloads])

  // Ask for the list again (the old one stays on screen until the new one arrives).
  const reloadGuests = () => setReloads((count) => count + 1)
  useEffect(() => {
    document.title = `${event.title} – RSVP`
  }, [event.title])

  async function run(action: () => Promise<void>) {
    setActionError(null)
    try {
      await action()
    } catch (error) {
      setActionError(describeError(error))
    }
  }

  async function invite(email: string): Promise<Guest> {
    const guest = await api.inviteGuest(event.id, email)
    setGuests((current) => (current.kind === 'ready' ? { kind: 'ready', guests: [...current.guests, guest] } : current))
    return guest
  }

  // Removing a guest can free a seat, so reload to see who was promoted.
  const remove = (guest: Guest) =>
    run(async () => {
      await api.revokeInvite(event.id, guest.id)
      reloadGuests()
    })

  const deleteEvent = () =>
    run(async () => {
      await api.deleteEvent(event.id)
      navigate('/')
    })

  const loaded = guests.kind === 'ready' ? guests.guests : null

  return (
    <Layout width="wide">
      <div className="host-grid">
        <section className="host-grid__main" aria-label="Event">
          {editing ? (
            <>
              <h1 className="title">Edit event</h1>
              <EventForm
                initial={eventToForm(event)}
                original={event}
                submitLabel="Save changes"
                busyLabel="Saving…"
                onCancel={() => setEditing(false)}
                onSubmit={async (fields) => {
                  onEventChanged(await api.updateEvent(event.id, fields))
                  reloadGuests() // a new capacity re-seats people
                  setEditing(false)
                }}
              />
            </>
          ) : (
            <>
              <EventDetails event={event} />
              <div className="toolbar">
                <button type="button" className="button" onClick={() => setEditing(true)}>
                  Edit event
                </button>
                <ConfirmAction
                  label="Delete event"
                  question="Delete this event and all its invites?"
                  confirmLabel="Yes, delete"
                  keepLabel="Keep event"
                  onConfirm={deleteEvent}
                />
              </div>
            </>
          )}
          {loaded && <SeatingPlan capacity={event.capacity} counts={countGuests(loaded)} />}
        </section>

        <section className="host-grid__side" aria-label="Guests">
          {loaded && <h2 className="section-title">Guests ({loaded.length})</h2>}
          {guests.kind === 'loading' && <p role="status">Loading guests…</p>}
          {guests.kind === 'error' && (
            <>
              <p role="alert" className="error-note">
                {guests.message}
              </p>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setGuests({ kind: 'loading' })
                  reloadGuests()
                }}
              >
                Try again
              </button>
            </>
          )}
          {actionError && (
            <p role="alert" className="error-note">
              {actionError}
            </p>
          )}

          {loaded && loaded.length === 0 && (
            <p className="empty">No one invited yet. Add an email below to send your first invite.</p>
          )}
          {loaded && loaded.length > 0 && (
            <ul className="guest-list" aria-label="Guest list">
              {loaded.map((guest) => (
                <li key={guest.id} className="guest-list__item">
                  <div className="guest-list__who">
                    <strong>{guest.email}</strong>
                    {guest.name && <span>{guest.name}</span>}
                  </div>
                  <StatusBadge status={guest.status} />
                  <div className="guest-list__actions">
                    <CopyLinkButton token={guest.inviteToken} guestName={guest.email} />
                    <ConfirmAction
                      label="Remove"
                      ariaLabel={`Remove ${guest.email}`}
                      question={`Remove ${guest.email}? They'll lose access to this event.`}
                      confirmLabel="Remove invite"
                      keepLabel="Keep"
                      onConfirm={() => remove(guest)}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}

          <InviteForm onInvite={invite} />
        </section>
      </div>
    </Layout>
  )
}

