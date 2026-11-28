import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'

// Proves the toolchain works: DOM rendering, jest-dom matchers, user events,
// and the accessibility matcher every page test will use later.
describe('test harness', () => {
  it('renders, queries and matches against the DOM', () => {
    render(<button>Save changes</button>)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
  })

  it('simulates a real click', async () => {
    let clicks = 0
    render(<button onClick={() => clicks++}>Go</button>)
    await userEvent.click(screen.getByRole('button', { name: 'Go' }))
    expect(clicks).toBe(1)
  })

  it('catches an accessibility violation and passes a clean page', async () => {
    const bad = render(<img src="x.png" />)
    expect((await axe(bad.container)).violations.length).toBeGreaterThan(0)
    bad.unmount()

    const good = render(<main><h1>Title</h1><img src="x.png" alt="A chair" /></main>)
    expect(await axe(good.container)).toHaveNoViolations()
  })
})
