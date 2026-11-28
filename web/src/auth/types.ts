// What the app needs from "logging in", as a small interface. The real one
// wraps supabase-js; tests hand in a stub. Screens never import supabase-js.

export interface Session {
  accessToken: string
  userId: string
  email: string
}

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_NOT_CONFIRMED'
  | 'INVALID_EMAIL'
  | 'WEAK_PASSWORD'
  | 'ALREADY_REGISTERED'
  | 'RATE_LIMITED'
  | 'NETWORK'
  | 'UNKNOWN'

export class AuthError extends Error {
  code: AuthErrorCode

  constructor(code: AuthErrorCode, message: string = code) {
    super(message)
    this.name = 'AuthError'
    this.code = code
  }
}

export interface Auth {
  getSession(): Promise<Session | null>
  // Calls back whenever the login changes (including signing out). Returns an unsubscribe.
  onChange(callback: (session: Session | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  // needsConfirmation is true when the project requires clicking an emailed link first.
  signUp(email: string, password: string): Promise<{ needsConfirmation: boolean }>
  signOut(): Promise<void>
}
