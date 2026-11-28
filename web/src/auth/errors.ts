import { GENERIC_ERROR } from '../api/errors'
import { AuthError } from './types'

// What to tell someone who couldn't log in or sign up.
export function describeAuthError(error: unknown): string {
  if (!(error instanceof AuthError)) return GENERIC_ERROR
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return "That email and password don't match. Check them and try again."
    case 'EMAIL_NOT_CONFIRMED':
      return 'Confirm your email first. Check your inbox for the link we sent.'
    case 'INVALID_EMAIL':
      return "That email address isn't accepted. Use a real address that can receive mail."
    case 'WEAK_PASSWORD':
      return 'Choose a stronger password: at least 6 characters, and not an obvious one.'
    case 'ALREADY_REGISTERED':
      return 'That email already has an account. Log in instead.'
    case 'RATE_LIMITED':
      return 'Too many attempts. Wait a few minutes and try again.'
    case 'NETWORK':
      return "Can't reach the server. Check your connection and try again."
    default:
      return GENERIC_ERROR
  }
}
