import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CopyLinkButton } from './CopyLinkButton'

describe('CopyLinkButton', () => {
  it('copies the guest page address, then confirms in words', async () => {
    const user = userEvent.setup() // installs a working clipboard
    render(<CopyLinkButton token="abc123" guestName="bob@example.com" />)
    await user.click(screen.getByRole('button', { name: 'Copy link for bob@example.com' }))
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/invite/abc123`)
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  })

  it('shows the link to copy by hand when the browser refuses to copy', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    render(<CopyLinkButton token="abc123" guestName="bob@example.com" />)
    await user.click(screen.getByRole('button', { name: 'Copy link for bob@example.com' }))
    expect(await screen.findByText(/couldn't copy/i)).toBeInTheDocument()
    expect(screen.getByLabelText('Invite link for bob@example.com')).toHaveValue(`${window.location.origin}/invite/abc123`)
  })
})
