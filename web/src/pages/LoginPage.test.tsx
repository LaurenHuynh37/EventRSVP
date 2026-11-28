import { describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { AuthError } from '../auth/types'
import { fakeApi, fakeAuth, session } from '../test/fakes'
import { inviteLink } from '../test/fixtures'
import { renderApp } from '../test/renderApp'

// '/invite/abc' is a real page we can land on, which shows where "next" sent us.
const apiForNext = () => fakeApi({ getInvite: async () => inviteLink() })
const field = (name: RegExp | string) => screen.getByLabelText(name)

async function logIn(user: ReturnType<typeof renderApp>['user'], email = 'bob@example.com', password = 'hunter22') {
  await user.type(field('Email'), email)
  await user.type(field('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Log in' }))
}

describe('login page', () => {
  it('asks for an email and a password', async () => {
    renderApp('/login')
    expect(await screen.findByRole('heading', { level: 1, name: 'Log in' })).toBeInTheDocument()
    expect(field('Email')).toHaveAttribute('type', 'email')
    expect(field('Password')).toHaveAttribute('type', 'password')
  })

  it('tells password managers which kind of password this is', async () => {
    const { user } = renderApp('/login')
    expect(await screen.findByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password')
    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(field('Password')).toHaveAttribute('autocomplete', 'new-password')
  })

  it('logs in with the trimmed email and goes to the page you were heading for', async () => {
    const { auth, user } = renderApp('/login?next=%2Finvite%2Fabc', { api: apiForNext() })
    await screen.findByRole('heading', { name: 'Log in' })
    await logIn(user, '  bob@example.com ')
    expect(auth.signIn).toHaveBeenCalledWith('bob@example.com', 'hunter22')
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
  })

  it('works with the Enter key from the password field', async () => {
    const { auth, user } = renderApp('/login', { api: fakeApi({ listEvents: async () => [] }) })
    await user.type(await screen.findByLabelText('Email'), 'bob@example.com')
    await user.type(field('Password'), 'hunter22{Enter}')
    expect(auth.signIn).toHaveBeenCalledOnce()
  })

  it('skips the form if you are already logged in', async () => {
    renderApp('/login?next=%2Finvite%2Fabc', { api: apiForNext(), auth: fakeAuth(session()) })
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Log in' })).not.toBeInTheDocument()
  })

  it('checks the fields before sending anything', async () => {
    const { auth, user } = renderApp('/login')
    await user.click(await screen.findByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('Enter your email.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    expect(field('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(auth.signIn).not.toHaveBeenCalled()

    await user.type(field('Email'), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument()
  })

  it('says so plainly when the password is wrong, keeps the email, and clears the password', async () => {
    const auth = fakeAuth(null, {
      signIn: async () => {
        throw new AuthError('INVALID_CREDENTIALS')
      },
    })
    const { user } = renderApp('/login', { auth })
    await screen.findByRole('heading', { name: 'Log in' })
    await logIn(user)
    expect(await screen.findByRole('alert')).toHaveTextContent("That email and password don't match")
    expect(field('Email')).toHaveValue('bob@example.com')
    expect(field('Password')).toHaveValue('')
  })

  it('shows "Logging in…" and blocks a second submit while waiting', async () => {
    let finish: () => void = () => {}
    const auth = fakeAuth(null, { signIn: () => new Promise<void>((resolve) => (finish = resolve)) })
    const { user } = renderApp('/login', { auth })
    await screen.findByRole('heading', { name: 'Log in' })
    await user.type(field('Email'), 'bob@example.com')
    await user.type(field('Password'), 'hunter22')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(screen.getByRole('button', { name: 'Logging in…' })).toBeDisabled()
    finish()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Log in' })).toBeEnabled())
  })
})

describe('creating an account', () => {
  async function toSignUp(services: Parameters<typeof renderApp>[1] = {}) {
    const utils = renderApp('/login?next=%2Finvite%2Fabc', { api: apiForNext(), ...services })
    await utils.user.click(await screen.findByRole('button', { name: 'Create an account' }))
    return utils
  }

  it('switches the page over, and back', async () => {
    const { user } = await toSignUp()
    expect(screen.getByRole('heading', { level: 1, name: 'Create an account' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I already have an account' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeInTheDocument()
  })

  it('asks for a password of at least 6 characters', async () => {
    const { auth, user } = await toSignUp()
    await user.type(field('Email'), 'new@example.com')
    await user.type(field('Password'), '123')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Use at least 6 characters.')).toBeInTheDocument()
    expect(auth.signUp).not.toHaveBeenCalled()
  })

  it('creates the account and goes where you were headed when no confirmation is needed', async () => {
    const { auth, user } = await toSignUp()
    await user.type(field('Email'), 'new@example.com')
    await user.type(field('Password'), 'hunter22')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(auth.signUp).toHaveBeenCalledWith('new@example.com', 'hunter22')
    expect(await screen.findByRole('heading', { level: 1, name: 'Launch party' })).toBeInTheDocument()
  })

  it('asks you to check your email when the project requires confirmation', async () => {
    const auth = fakeAuth(null, { signUp: async () => ({ needsConfirmation: true }) })
    const { user } = await toSignUp({ auth })
    await user.type(field('Email'), 'new@example.com')
    await user.type(field('Password'), 'hunter22')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument()
    expect(screen.getByText(/new@example.com/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('points an existing user to the login form', async () => {
    const auth = fakeAuth(null, {
      signUp: async () => {
        throw new AuthError('ALREADY_REGISTERED')
      },
    })
    const { user } = await toSignUp({ auth })
    await user.type(field('Email'), 'bob@example.com')
    await user.type(field('Password'), 'hunter22')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That email already has an account. Log in instead.')
  })
})

describe('accessibility', () => {
  it('has no violations in either mode, or with errors showing', async () => {
    const { container, user } = renderApp('/login')
    await screen.findByRole('heading', { name: 'Log in' })
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await screen.findByText('Enter your email.')
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Create an account' }))
    expect(await axe(container)).toHaveNoViolations()
  })
})
