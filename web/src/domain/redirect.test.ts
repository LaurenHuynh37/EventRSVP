import { describe, expect, it } from 'vitest'
import { loginUrl, safeNext } from './redirect'

describe('safeNext', () => {
  it('allows a page on this site', () => {
    expect(safeNext('/events/e1')).toBe('/events/e1')
    expect(safeNext('/events/e1?tab=guests')).toBe('/events/e1?tab=guests')
  })

  it('falls back to the home page when there is nothing to return to', () => {
    expect(safeNext(null)).toBe('/')
    expect(safeNext('')).toBe('/')
  })

  it.each([
    'https://evil.example.com/steal',
    '//evil.example.com',
    '/\\evil.example.com',
    'javascript:alert(1)',
    'events/e1',
  ])('refuses %s, because a login link must not bounce you to another site', (next) => {
    expect(safeNext(next)).toBe('/')
  })
})

describe('loginUrl', () => {
  it('remembers where you were going', () => {
    expect(loginUrl('/events/e1', '')).toBe('/login?next=%2Fevents%2Fe1')
  })

  it('keeps the query string of the page you were going to', () => {
    expect(loginUrl('/events/e1', '?tab=guests')).toBe('/login?next=%2Fevents%2Fe1%3Ftab%3Dguests')
  })

  it('does not remember the home page', () => {
    expect(loginUrl('/', '')).toBe('/login')
  })
})
