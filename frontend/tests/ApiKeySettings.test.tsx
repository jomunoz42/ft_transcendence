import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

import ApiKeySettings from '../src/components/ApiKeySettings.tsx'

type ApiKeyRecord = {
  id: number
  label: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function key(overrides: Partial<ApiKeyRecord> = {}): ApiKeyRecord {
  return {
    id: 1,
    label: 'CI deploy',
    created_at: '2026-12-07T18:00:00Z',
    last_used_at: null,
    revoked_at: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

it('lists active and revoked API keys without exposing their secrets', async () => {
  vi.mocked(fetch).mockResolvedValue(json([
    key(),
    key({ id: 2, label: 'Old script', revoked_at: '2026-12-07T19:00:00Z' }),
  ]))

  render(<ApiKeySettings />)

  expect(await screen.findByText('CI deploy')).toBeTruthy()
  expect(screen.getByText('Old script')).toBeTruthy()
  expect(screen.getByText('Active')).toBeTruthy()
  expect(screen.getByText('Revoked')).toBeTruthy()
  expect(screen.queryByLabelText('New API key')).toBeNull()
})

it('creates, copies and dismisses a raw key that is shown only once', async () => {
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockImplementation(async (_input, init) => {
    if (init?.method === 'POST') {
      expect(init.body).toBe(JSON.stringify({ label: 'CI deploy' }))
      return json({ ...key(), key: 'secret-api-key' })
    }
    return json([])
  })
  const user = userEvent.setup()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText')
  render(<ApiKeySettings />)

  await screen.findByText('No API keys yet.')
  await user.type(screen.getByLabelText('Key label'), '  CI deploy  ')
  await user.click(screen.getByRole('button', { name: 'Create API key' }))

  const rawKey = await screen.findByLabelText<HTMLInputElement>('New API key')
  expect(rawKey.value).toBe('secret-api-key')
  expect(screen.getByText(/will not be shown again/i)).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Copy API key' }))
  expect(writeText).toHaveBeenCalledWith('secret-api-key')
  expect(await screen.findByText('API key copied.')).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'I saved it' }))
  expect(screen.queryByLabelText('New API key')).toBeNull()
})

it('requires confirmation and keeps a successful revocation visible locally', async () => {
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockImplementation(async (_input, init) => {
    if (init?.method === 'DELETE') return json(null)
    return json([key()])
  })
  const user = userEvent.setup()
  render(<ApiKeySettings />)

  await screen.findByText('CI deploy')
  await user.click(screen.getByRole('button', { name: 'Revoke CI deploy' }))
  await user.click(screen.getByRole('button', { name: 'Confirm revoke CI deploy' }))

  await waitFor(() => expect(fetch).toHaveBeenCalledWith(
    '/api/v1/api-keys/1',
    expect.objectContaining({ method: 'DELETE' }),
  ))
  expect(await screen.findByText('API key revoked.')).toBeTruthy()
  expect(screen.getByText('Revoked')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Revoke CI deploy' })).toBeNull()
})

it('retries list failures without claiming that the user has no keys', async () => {
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockResolvedValueOnce(json({ detail: 'Key service unavailable' }, 503))
    .mockResolvedValueOnce(json([]))
  const user = userEvent.setup()
  render(<ApiKeySettings />)

  expect(await screen.findByText('Key service unavailable')).toBeTruthy()
  expect(screen.queryByText('No API keys yet.')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Try again' }))

  expect(await screen.findByText('No API keys yet.')).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps a key active when revocation fails', async () => {
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockImplementation(async (_input, init) => {
    if (init?.method === 'DELETE') {
      return json({ detail: 'Could not revoke this key' }, 503)
    }
    return json([key()])
  })
  const user = userEvent.setup()
  render(<ApiKeySettings />)

  await screen.findByText('CI deploy')
  await user.click(screen.getByRole('button', { name: 'Revoke CI deploy' }))
  await user.click(screen.getByRole('button', { name: 'Confirm revoke CI deploy' }))

  expect((await screen.findByRole('alert')).textContent).toBe('Could not revoke this key')
  expect(screen.getByText('Active')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Confirm revoke CI deploy' })).toBeTruthy()
})

function deferredList() {
  let resolve: (keys: ApiKeyRecord[]) => void = () => {}
  const response = new Promise<Response>((done) => {
    resolve = (keys) => done(json(keys))
  })
  return { response, resolve }
}

it('waits for a delayed list before creating so it cannot hide the new key', async () => {
  const list = deferredList()
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockImplementation(async (_input, init) => {
    if (init?.method === 'POST') return json({ ...key({ id: 2, label: 'New key' }), key: 'secret' })
    return list.response
  })
  const user = userEvent.setup()
  render(<ApiKeySettings />)

  const create = screen.getByRole<HTMLButtonElement>('button', { name: 'Create API key' })
  expect(screen.getByLabelText<HTMLInputElement>('Key label').disabled).toBe(true)
  expect(create.disabled).toBe(true)

  list.resolve([key()])
  await screen.findByText('CI deploy')
  await user.type(screen.getByLabelText('Key label'), 'New key')
  await user.click(create)

  expect(await screen.findByLabelText('New API key')).toBeTruthy()
  expect(screen.getByText('New key')).toBeTruthy()
  expect(screen.getByText('CI deploy')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Revoke New key' })).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps creation locked after a failed list until a retry succeeds', async () => {
  const retry = deferredList()
  const fetch = vi.mocked(globalThis.fetch)
  fetch.mockResolvedValueOnce(json({ detail: 'Key service unavailable' }, 503))
    .mockReturnValueOnce(retry.response)
  const user = userEvent.setup()
  render(<ApiKeySettings />)

  await screen.findByText('Key service unavailable')
  const label = screen.getByLabelText<HTMLInputElement>('Key label')
  const create = screen.getByRole<HTMLButtonElement>('button', { name: 'Create API key' })
  expect(label.disabled).toBe(true)
  expect(create.disabled).toBe(true)

  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(label.disabled).toBe(true)
  expect(create.disabled).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(2)

  retry.resolve([])
  await screen.findByText('No API keys yet.')
  expect(label.disabled).toBe(false)
  await user.type(label, 'New key')
  expect(create.disabled).toBe(false)
})
