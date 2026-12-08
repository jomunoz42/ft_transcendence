import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import SettingsPage from '../src/pages/SettingsPage.tsx'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function settings() {
  return render(<SettingsPage
    user={{ id: 1, display_name: 'Initial' }}
    onDisplayNameChange={vi.fn()}
    onAvatarChange={vi.fn()}
    onAccountDeleted={vi.fn()}
  />)
}

it('waits for the initial profile response before an edit can be submitted', async () => {
  let resolveProfile!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => { resolveProfile = resolve })
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/api/v1/api-keys')) return json([])
    if (init?.method === 'POST') {
      return json({ display_name: 'Edited', bio: 'New bio', is_top10_public: true })
    }
    return pending
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  settings()

  const name = screen.getByRole('textbox', { name: 'Display name' })
  const bio = screen.getByRole('textbox', { name: 'About you' })
  const visibility = screen.getByRole('checkbox', { name: /Public Top 10/ })
  const save = screen.getByRole('button', { name: 'Save changes' })
  const profileCard = screen.getByRole('heading', { name: 'Profile details' }).closest('section')!
  expect(profileCard.contains(visibility)).toBe(true)
  expect(profileCard.contains(save)).toBe(true)
  expect(visibility.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Visibility' })).toBeNull()
  for (const control of [name, bio, visibility, save]) {
    expect(control).toHaveProperty('disabled', true)
  }
  await user.click(save)
  const profileReads = fetch.mock.calls.filter(([input]) => {
    return String(input).includes('/api/v1/profiles/me')
  })
  expect(profileReads).toHaveLength(1)

  resolveProfile(json({ display_name: 'Authoritative', bio: 'Old bio', is_top10_public: false }))
  await waitFor(() => expect(save).toHaveProperty('disabled', false))
  expect(name).toHaveProperty('value', 'Authoritative')
  await user.clear(name)
  await user.type(name, 'Edited')
  await user.clear(bio)
  await user.type(bio, 'New bio')
  await user.click(visibility)
  await user.click(save)

  await screen.findByText('Profile saved.')
  const update = fetch.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(String(update?.[1]?.body))).toEqual({
    display_name: 'Edited', bio: 'New bio', is_top10_public: true,
  })
})

it('keeps editing and saving disabled when the initial profile read fails', async () => {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).includes('/api/v1/api-keys')) return json([])
    return json({ detail: 'Profile unavailable' }, 503)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  settings()

  expect(await screen.findByText('Profile unavailable')).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Display name' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('textbox', { name: 'About you' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('checkbox', { name: /Public Top 10/ })).toHaveProperty('disabled', true)
  const save = screen.getByRole('button', { name: 'Save changes' })
  expect(save).toHaveProperty('disabled', true)
  await user.click(save)
  const profileReads = fetch.mock.calls.filter(([input]) => {
    return String(input).includes('/api/v1/profiles/me')
  })
  expect(profileReads).toHaveLength(1)
})
