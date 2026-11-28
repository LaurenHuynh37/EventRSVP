import { useState, type FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { describeAuthError } from '../auth/errors'
import { useSession } from '../auth/sessionContext'
import { FormField } from '../components/FormField'
import { Layout } from '../components/Layout'
import { isValidEmail } from '../domain/email'
import { safeNext } from '../domain/redirect'

type Mode = 'login' | 'signup'
type Errors = { email?: string; password?: string }

const MIN_PASSWORD = 6 // Supabase's default minimum

function validate(mode: Mode, email: string, password: string): Errors {
  const errors: Errors = {}
  if (!email.trim()) errors.email = 'Enter your email.'
  else if (!isValidEmail(email)) errors.email = 'Enter a valid email address.'
  if (!password) errors.password = 'Enter your password.'
  else if (mode === 'signup' && password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`
  return errors
}

export function LoginPage() {
  const { session, loading, auth } = useSession()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))

  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmFor, setConfirmFor] = useState<string | null>(null)

  // Signing in (or up, when no confirmation is needed) makes a session appear;
  // seeing one is what sends you on, and it also skips this page if you're already in.
  if (!loading && session) return <Navigate to={next} replace />

  function switchMode(to: Mode) {
    setMode(to)
    setErrors({})
    setSubmitError(null)
    setPassword('')
    setConfirmFor(null)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = validate(mode, email, password)
    setErrors(found)
    if (found.email || found.password) return

    setBusy(true)
    setSubmitError(null)
    try {
      if (mode === 'login') {
        await auth.signIn(email.trim(), password)
      } else {
        const { needsConfirmation } = await auth.signUp(email.trim(), password)
        if (needsConfirmation) setConfirmFor(email.trim())
      }
    } catch (error) {
      setSubmitError(describeAuthError(error))
      setPassword('')
    } finally {
      setBusy(false)
    }
  }

  if (confirmFor) {
    return (
      <Layout>
        <h1 className="title">Check your email</h1>
        <p>
          We sent a link to <strong>{confirmFor}</strong>. Open it to finish creating your account, then log in.
        </p>
        <button type="button" className="button" onClick={() => switchMode('login')}>
          Back to log in
        </button>
      </Layout>
    )
  }

  const isLogin = mode === 'login'
  return (
    <Layout>
      <h1 className="title">{isLogin ? 'Log in' : 'Create an account'}</h1>
      <form className="form" onSubmit={submit} noValidate>
        <FormField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          error={errors.email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <FormField
          label="Password"
          type="password"
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          value={password}
          error={errors.password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {submitError && (
          <p role="alert" className="error-note">
            {submitError}
          </p>
        )}
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? (isLogin ? 'Logging in…' : 'Creating account…') : isLogin ? 'Log in' : 'Create account'}
        </button>
      </form>
      <p className="switch-mode">
        <button type="button" className="button button--quiet" onClick={() => switchMode(isLogin ? 'signup' : 'login')}>
          {isLogin ? 'Create an account' : 'I already have an account'}
        </button>
      </p>
    </Layout>
  )
}
