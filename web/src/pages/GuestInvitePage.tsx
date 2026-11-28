import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { useApi } from '../api/apiContext'
import { ApiError, describeError } from '../api/errors'
import type { InviteLink, Reply } from '../api/types'
import { EventDetails } from '../components/EventDetails'
import { Layout } from '../components/Layout'
import { ReplyCard } from '../components/ReplyCard'

type Load = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; invite: InviteLink }

// A guest opens their private link and answers. No login anywhere: the secret
// in the address is the credential, and the page never touches the login system.
export function GuestInvitePage() {
  const { token = '' } = useParams()
  // Keyed by token so opening a different link starts from a clean slate.
  return <GuestInvite key={token} token={token} />
}

function GuestInvite({ token }: { token: string }) {
  const api = useApi()
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true // ignore an answer that arrives after we've moved on
    api.getInvite(token).then(
      (invite) => {
        if (!active) return
        setName(invite.rsvp.name ?? '')
        setLoad({ kind: 'ready', invite })
      },
      (error: unknown) => {
        if (active) setLoad({ kind: 'error', error })
      },
    )
    return () => {
      active = false
    }
  }, [api, token, attempt])

  const retry = () => {
    setLoad({ kind: 'loading' })
    setAttempt((count) => count + 1)
  }

  const title = load.kind === 'ready' ? load.invite.event.title : null
  useEffect(() => {
    document.title = title ? `${title} – RSVP` : 'RSVP'
  }, [title])

  async function reply(answer: Reply) {
    if (load.kind !== 'ready') return
    setSaving(true)
    setSaveError(null)
    try {
      const rsvp = await api.setInviteRsvp(token, answer, name.trim() || undefined)
      setLoad({ kind: 'ready', invite: { ...load.invite, rsvp } })
    } catch (error) {
      setSaveError(describeError(error))
    } finally {
      setSaving(false)
    }
  }

  if (load.kind === 'loading') {
    return (
      <Layout bare>
        <p role="status">Loading invite…</p>
      </Layout>
    )
  }

  if (load.kind === 'error') {
    if (load.error instanceof ApiError && load.error.code === 'NOT_FOUND') {
      return (
        <Layout bare>
          <h1 className="title">This invite link doesn't work anymore</h1>
          <p>Ask the host for a new one.</p>
        </Layout>
      )
    }
    return (
      <Layout bare>
        <h1 className="title">We couldn't open your invite</h1>
        <p role="alert" className="error-note">
          {describeError(load.error)}
        </p>
        <button type="button" className="button" onClick={retry}>
          Try again
        </button>
      </Layout>
    )
  }

  const { event, rsvp } = load.invite
  return (
    <Layout bare>
      <EventDetails event={event} />

      <ReplyCard status={rsvp.status} saving={saving} onReply={reply} name={name} onNameChange={setName} />
      {saveError && (
        <p role="alert" className="error-note">
          {saveError}
        </p>
      )}
      <p className="fine-print">
        This invite is for <strong>{rsvp.email}</strong>. Keep the link private: anyone who has it can reply for you.
      </p>
    </Layout>
  )
}
