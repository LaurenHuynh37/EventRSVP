import { useId } from 'react'
import type { Reply, Status } from '../api/types'
import { REPLY_OPTIONS, replyForStatus, statusInfo } from '../domain/status'
import { StatusBadge } from './StatusBadge'

interface Props {
  status: Status
  saving: boolean
  onReply: (reply: Reply) => void
  // Supply both to show the optional name field (guests replying through a link).
  name?: string
  onNameChange?: (name: string) => void
}

// The reply card: one question, three answers. Modelled on the printed
// reply card that comes with an invitation -- tick a box.
// Tapping an answer sends it at once; the name (if any) goes along with it.
export function ReplyCard({ status, saving, onReply, name, onNameChange }: Props) {
  const ids = { question: useId(), name: useId(), hint: useId() }
  const chosen = replyForStatus(status)
  const info = statusInfo(status)

  return (
    <section className="reply-card">
      <h2 id={ids.question} className="reply-card__question">
        Will you come?
      </h2>

      {onNameChange && (
        <div className="field">
          <label htmlFor={ids.name}>Your name (optional)</label>
          <input
            id={ids.name}
            type="text"
            value={name ?? ''}
            maxLength={100}
            autoComplete="name"
            aria-describedby={ids.hint}
            onChange={(event) => onNameChange(event.target.value)}
          />
          <p id={ids.hint} className="field__hint">
            Sent with your answer.
          </p>
        </div>
      )}

      <div role="group" aria-labelledby={ids.question} className="reply-card__answers">
        {REPLY_OPTIONS.map(({ reply, label }) => (
          <button
            key={reply}
            type="button"
            className="answer"
            aria-pressed={chosen === reply}
            disabled={saving}
            onClick={() => onReply(reply)}
          >
            <span className="answer__box" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path className="answer__tick" d="M3 8.5l3.2 3.2L13 4.8" pathLength="1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            {label}
          </button>
        ))}
      </div>

      <div role="status" aria-live="polite" className="reply-card__result">
        {saving ? (
          <p>Saving…</p>
        ) : (
          <>
            <StatusBadge status={status} />
            <p>{info.explanation}</p>
          </>
        )}
      </div>
    </section>
  )
}
