import '@testing-library/jest-dom/vitest'
import { afterEach, expect } from 'vitest'
import { cleanup } from '@testing-library/react'
import * as axeMatchers from 'vitest-axe/matchers'

expect.extend(axeMatchers)

// Fix the viewer's timezone so tests about "your time" give the same answer on every machine.
process.env.TZ = 'UTC'

// Unmount whatever a test rendered so the next one starts with an empty page.
afterEach(() => {
  cleanup()
})
