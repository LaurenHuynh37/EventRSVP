import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'
import type { Status } from '../api/types'
import { ReplyCard } from './ReplyCard'

function setup(over: Partial<React.ComponentProps<typeof ReplyCard>> = {}) {
  const onReply = vi.fn()
  const props = { status: 'pending' as Status, saving: false, onReply, ...over }
  const utils = render(<ReplyCard {...props} />)
  return { ...utils, onReply }
}

const pressed = () =>
  screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)

describe('ReplyCard', () => {
  it('asks the question and offers the three answers in order', () => {
    setup()
    const group = screen.getByRole('group', { name: 'Will you come?' })
    const labels = Array.from(group.querySelectorAll('button')).map((b) => b.textContent)
    expect(labels).toEqual(["I'm going", 'Maybe', "Can't make it"])
  })

  it.each<[Status, string[]]>([
    ['pending', []],
    ['going', ["I'm going"]],
    ['waitlisted', ["I'm going"]], // you asked to come; the server put you on the waitlist
    ['maybe', ['Maybe']],
    ['declined', ["Can't make it"]],
  ])('with status %s, shows %j as chosen', (status, expected) => {
    setup({ status })
    expect(pressed()).toEqual(expected)
  })

  it('sends the plain answer when one is tapped', async () => {
    const { onReply } = setup()
    await userEvent.click(screen.getByRole('button', { name: "I'm going" }))
    await userEvent.click(screen.getByRole('button', { name: 'Maybe' }))
    await userEvent.click(screen.getByRole('button', { name: "Can't make it" }))
    expect(onReply.mock.calls.map((c) => c[0])).toEqual(['yes', 'maybe', 'no'])
  })

  it('lets you tap the answer you already gave, so a changed name can be sent again', async () => {
    const { onReply } = setup({ status: 'going' })
    await userEvent.click(screen.getByRole('button', { name: "I'm going" }))
    expect(onReply).toHaveBeenCalledWith('yes')
  })

  it('works from the keyboard', async () => {
    const { onReply } = setup()
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onReply).toHaveBeenCalledWith('yes')
  })

  it('says "Saving…" and blocks further taps while a reply is in flight', () => {
    setup({ saving: true, status: 'going' })
    expect(screen.getByRole('status')).toHaveTextContent('Saving…')
    for (const button of screen.getAllByRole('button')) expect(button).toBeDisabled()
  })

  it('shows what your reply means, in plain words', () => {
    setup({ status: 'waitlisted' })
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('On the waitlist')
    expect(status).toHaveTextContent(/if a seat opens up you'll move to going automatically/i)
  })

  it('offers a name field only when asked to, and reports typing', async () => {
    const onNameChange = vi.fn()
    const { rerender } = setup()
    expect(screen.queryByLabelText(/your name/i)).not.toBeInTheDocument()
    rerender(<ReplyCard status="pending" saving={false} onReply={() => {}} name="" onNameChange={onNameChange} />)
    await userEvent.type(screen.getByLabelText('Your name (optional)'), 'N')
    expect(onNameChange).toHaveBeenCalledWith('N')
  })

  it('has no accessibility violations', async () => {
    const pending = setup()
    expect(await axe(pending.container)).toHaveNoViolations()
    pending.unmount()
    const waitlisted = setup({ status: 'waitlisted', name: 'Newt', onNameChange: () => {} })
    expect(await axe(waitlisted.container)).toHaveNoViolations()
  })
})
