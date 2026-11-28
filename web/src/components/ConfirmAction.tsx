import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

interface Props {
  label: string
  // When several look alike (one Remove per guest), say which one.
  ariaLabel?: string
  question: string
  confirmLabel: string
  keepLabel: string
  onConfirm: () => void | Promise<void>
}

// A destructive action that asks first. Clicking the label only opens the
// question; nothing happens until the second, explicit click. Focus lands on
// the SAFE choice, so pressing Enter by reflex backs out instead of deleting.
export function ConfirmAction({ label, ariaLabel, question, confirmLabel, keepLabel, onConfirm }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const keepButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (open) keepButton.current?.focus()
  }, [open])

  async function confirm() {
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
      setOpen(false)
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !busy) setOpen(false)
  }

  if (!open) {
    return (
      <button type="button" className="button button--danger-quiet" aria-label={ariaLabel} onClick={() => setOpen(true)}>
        {label}
      </button>
    )
  }

  return (
    <div className="confirm" role="group" aria-label={label} onKeyDown={onKeyDown}>
      <p className="confirm__question">{question}</p>
      <div className="confirm__actions">
        <button type="button" className="button button--danger" disabled={busy} onClick={confirm}>
          {confirmLabel}
        </button>
        <button type="button" className="button" ref={keepButton} disabled={busy} onClick={() => setOpen(false)}>
          {keepLabel}
        </button>
      </div>
    </div>
  )
}
