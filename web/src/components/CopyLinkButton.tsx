import { useEffect, useRef, useState } from 'react'
import { inviteUrl } from '../domain/links'

type State = 'idle' | 'copied' | 'failed'

// Copies a guest's private link. If the browser won't allow copying (for
// example on a plain-http address) it shows the link instead, ready to select.
export function CopyLinkButton({ token, guestName }: { token: string; guestName: string }) {
  const [state, setState] = useState<State>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const url = inviteUrl(token)

  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setState('copied')
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setState('idle'), 2500)
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <button
        type="button"
        className="button button--small"
        aria-label={state === 'copied' ? undefined : `Copy link for ${guestName}`}
        onClick={copy}
      >
        {state === 'copied' ? 'Link copied' : 'Copy link'}
      </button>
      {state === 'copied' && <span role="status" className="sr-only">Link copied</span>}
      {state === 'failed' && (
        <span className="copy-fallback">
          <span>Couldn't copy automatically. Select the link below and copy it.</span>
          <input
            readOnly
            aria-label={`Invite link for ${guestName}`}
            value={url}
            onFocus={(event) => event.target.select()}
          />
        </span>
      )}
    </>
  )
}
