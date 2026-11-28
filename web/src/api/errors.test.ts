import { describe, expect, it } from 'vitest'
import { ApiError, describeError } from './errors'

describe('describeError', () => {
  it('shows the server’s own message for a rejected form field', () => {
    expect(describeError(new ApiError('BAD_REQUEST', 'capacity must be a whole number.', 400))).toBe(
      'capacity must be a whole number.',
    )
  })

  it('says what to do when the network is down', () => {
    expect(describeError(new ApiError('NETWORK', 'x', 0))).toBe(
      "Can't reach the server. Check your connection and try again.",
    )
  })

  it('does not reveal whether a hidden page exists', () => {
    expect(describeError(new ApiError('NOT_FOUND', 'Event not found.', 404))).toBe(
      "This page doesn't exist, or you don't have access to it.",
    )
  })

  it('explains a permission problem', () => {
    expect(describeError(new ApiError('PERMISSION_DENIED', 'Only the host can do that.', 403))).toBe(
      'Only the host can do that.',
    )
  })

  it('asks for a login when the session is gone', () => {
    expect(describeError(new ApiError('UNAUTHORIZED', 'Log in to continue.', 401))).toBe('Log in to continue.')
  })

  it('stays calm about server faults and anything unexpected, without leaking details', () => {
    const generic = 'Something went wrong on our side. Try again in a moment.'
    expect(describeError(new ApiError('SERVER_ERROR', '<html>stack trace</html>', 500))).toBe(generic)
    expect(describeError(new ApiError('SERVER_MISCONFIGURED', 'Add Supabase_URL', 500))).toBe(generic)
    expect(describeError(new Error('boom'))).toBe(generic)
    expect(describeError('weird')).toBe(generic)
  })
})
