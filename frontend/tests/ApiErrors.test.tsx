import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import AuthPage from '../src/pages/AuthPage.tsx'
import SettingsPage from '../src/pages/SettingsPage.tsx'
import { api } from '../src/lib/api.ts'
import { json } from './notificationsServer.ts'

it.each([
  [422, { field: 'password', reason: 'must be 8 to 128 characters' }, 'password: must be 8 to 128 characters'],
  [422, { field: 'display_name', reason: 'required' }, 'display name: required'],
  [409, 'Email already registered', 'Email already registered'],
  [422, [{ loc: ['body', 'display_name'], msg: 'String should have at most 100 characters' }], 'display_name: String should have at most 100 characters'],
  [400, { message: 'Invalid request' }, 'Invalid request'],
  [422, { field: 'email' }, 'The server returned an error (HTTP 422). Check that the backend is running.'],
] as const)('formats HTTP %s detail %j', async (status, detail, message) => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ detail }, status)))

  await expect(api('/api/v1/test')).rejects.toMatchObject({
    status,
    detail,
    message,
  })
})

it('announces an expired protected session without treating a failed login as expiry', async () => {
  const onSessionExpired = vi.fn()
  window.addEventListener('myplaylist:session-expired', onSessionExpired)
  vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'Not authenticated' }, 401)))

  try {
    await expect(api('/api/v1/profiles/me')).rejects.toMatchObject({ status: 401 })
    expect(onSessionExpired).toHaveBeenCalledOnce()

    await expect(api('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@example.com', password: 'wrong-password' }),
    })).rejects.toMatchObject({ status: 401 })
    expect(onSessionExpired).toHaveBeenCalledOnce()
  } finally {
    window.removeEventListener('myplaylist:session-expired', onSessionExpired)
  }
})

it('shows the backend registration field and reason in the form', async () => {
  const fetch = vi.fn(async () => json({
    detail: { field: 'password', reason: 'must be 8 to 128 characters' },
  }, 422))
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const onAuthenticated = vi.fn()

  render(<AuthPage register onAuthenticated={onAuthenticated} />)
  await user.type(screen.getByLabelText('Display name'), 'Alice')
  await user.type(screen.getByLabelText('Email address'), 'alice@example.com')
  await user.type(screen.getByLabelText('Password'), 'validPassword123')
  await user.click(screen.getByRole('button', { name: /Create account/ }))

  expect((await screen.findByRole('alert')).textContent).toBe('password: must be 8 to 128 characters')
  expect(fetch).toHaveBeenCalledOnce()
  expect(onAuthenticated).not.toHaveBeenCalled()
})

it('keeps validation feedback visible in the profile settings form', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/api/v1/api-keys')) return json([])
    if (init?.method === 'POST') {
      return json({ detail: [{
        loc: ['body', 'display_name'],
        msg: 'Value error, contains a NUL character',
      }] }, 422)
    }

    return json({ display_name: 'Alice', bio: '', is_top10_public: false })
  }))
  const user = userEvent.setup()

  render(<SettingsPage
    user={{ id: 1, display_name: 'Alice' }}
    onDisplayNameChange={vi.fn()}
    onAvatarChange={vi.fn()}
    onAccountDeleted={vi.fn()}
  />)
  const save = screen.getByRole('button', { name: 'Save changes' })
  await waitFor(() => expect(save).toHaveProperty('disabled', false))
  await user.click(save)

  expect(await screen.findByText(
    'display_name: Value error, contains a NUL character',
  )).toBeTruthy()
})
