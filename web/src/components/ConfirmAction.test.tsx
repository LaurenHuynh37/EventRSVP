import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'
import { ConfirmAction } from './ConfirmAction'

function setup(onConfirm = vi.fn()) {
  const utils = render(
    <ConfirmAction label="Delete event" question="Delete this event and all its invites?" confirmLabel="Yes, delete" keepLabel="Keep event" onConfirm={onConfirm} />,
  )
  return { ...utils, onConfirm }
}

describe('ConfirmAction', () => {
  it('does nothing until you confirm: the first click only asks', async () => {
    const { onConfirm } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Delete this event and all its invites?')).toBeInTheDocument()
  })

  it('goes ahead when you confirm', async () => {
    const { onConfirm } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('backs out cleanly', async () => {
    const { onConfirm } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep event' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Delete event' })).toBeInTheDocument()
    expect(screen.queryByText(/Delete this event/)).not.toBeInTheDocument()
  })

  it('puts keyboard focus on the safe choice, so Enter cannot delete by accident', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    expect(screen.getByRole('button', { name: 'Keep event' })).toHaveFocus()
  })

  it('closes on Escape', async () => {
    setup()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByText(/Delete this event/)).not.toBeInTheDocument()
  })

  it('stays open and disabled while the action runs', async () => {
    let finish: () => void = () => {}
    const { onConfirm } = setup(vi.fn(() => new Promise<void>((resolve) => (finish = resolve))))
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(screen.getByRole('button', { name: 'Yes, delete' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    finish()
  })

  it('has no accessibility violations open or closed', async () => {
    const { container } = setup()
    expect(await axe(container)).toHaveNoViolations()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    expect(await axe(container)).toHaveNoViolations()
  })
})
