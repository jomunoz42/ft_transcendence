import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import AuthPage from '../src/pages/AuthPage.tsx'

const oauthErrors = [
  [
    'oauth_denied',
    '42 login was cancelled. You can try again when you are ready.',
  ],
  [
    'state_mismatch',
    'Your 42 login session expired or could not be verified. Please try again.',
  ],
  [
    'provider_error',
    '42 could not complete the login. Please try again later.',
  ],
  [
    'email_taken',
    'That 42 email is already used by a password account. Sign in with email and password.',
  ],
  [
    'email_missing',
    'Your 42 account does not provide a valid email address, so it cannot be used to sign in.',
  ],
  [
    'account_deleted',
    'This account has been deleted and cannot be used to sign in.',
  ],
] as const

it('links to the same-origin 42 login endpoint', () => {
  window.history.replaceState({}, '', '/login')

  render(<AuthPage onAuthenticated={vi.fn()} />)

  const loginLink = screen.getByRole('link', {
    name: 'Login with 42',
  })

  expect(loginLink.getAttribute('href')).toBe(
    '/api/v1/auth/42',
  )
})

it.each(oauthErrors)(
  'shows a safe message for the %s callback error',
  (errorCode, expectedMessage) => {
    window.history.replaceState(
      {},
      '',
      `/login?error=${errorCode}`,
    )

    render(<AuthPage onAuthenticated={vi.fn()} />)

    expect(screen.getByRole('alert').textContent).toBe(
      expectedMessage,
    )
  },
)

it('does not expose an unknown callback error value', () => {
  window.history.replaceState(
    {},
    '',
    '/login?error=secret-provider-detail',
  )

  render(<AuthPage onAuthenticated={vi.fn()} />)

  expect(screen.getByRole('alert').textContent).toBe(
    'We could not complete the 42 login. Please try again.',
  )
  expect(
    screen.queryByText('secret-provider-detail'),
  ).toBeNull()
})

it('preserves the email and password login form', () => {
  render(<AuthPage onAuthenticated={vi.fn()} />)

  expect(screen.getByLabelText('Email address')).toBeTruthy()
  expect(screen.getByLabelText('Password')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Sign in/ })).toBeTruthy()
})

it('preserves registration without showing the 42 login link', () => {
  render(
    <AuthPage
      register
      onAuthenticated={vi.fn()}
    />,
  )

  expect(screen.getByLabelText('Display name')).toBeTruthy()
  expect(screen.getByLabelText('Email address')).toBeTruthy()
  expect(screen.getByLabelText('Password')).toBeTruthy()
  expect(screen.getByRole('button', { name: /Create account/ })).toBeTruthy()
  expect(
    screen.queryByRole('link', { name: 'Login with 42' }),
  ).toBeNull()
})
