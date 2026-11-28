import { describe, expect, it } from 'vitest'
import { isValidEmail } from './email'

describe('isValidEmail', () => {
  it.each(['bob@example.com', 'a.b+c@sub.example.co.uk', '  bob@example.com  '])('accepts %s', (email) => {
    expect(isValidEmail(email)).toBe(true)
  })

  it.each(['', 'bob', 'bob@', '@example.com', 'bob@example', 'bob @example.com', 'a@b@c.com'])('rejects %j', (email) => {
    expect(isValidEmail(email)).toBe(false)
  })
})
