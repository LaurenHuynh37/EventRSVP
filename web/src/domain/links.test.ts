import { describe, expect, it } from 'vitest'
import { inviteUrl } from './links'

describe('inviteUrl', () => {
  it('builds the page address a guest opens, on the given site', () => {
    expect(inviteUrl('abc123', 'https://rsvp.example.com')).toBe('https://rsvp.example.com/invite/abc123')
  })

  it('does not double a trailing slash on the site address', () => {
    expect(inviteUrl('abc123', 'https://rsvp.example.com/')).toBe('https://rsvp.example.com/invite/abc123')
  })

  it('points at the page, not the API', () => {
    expect(inviteUrl('abc123', 'http://x')).not.toContain('/api/')
  })

  it('escapes anything that is not URL-safe', () => {
    expect(inviteUrl('a/b c', 'http://x')).toBe('http://x/invite/a%2Fb%20c')
  })

  it('defaults to the current site', () => {
    expect(inviteUrl('abc123')).toBe(`${window.location.origin}/invite/abc123`)
  })
})
