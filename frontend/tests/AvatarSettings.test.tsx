import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import AvatarSettings from '../src/components/AvatarSettings.tsx'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function renderSettings(
  avatarUrl = '/api/v1/avatars/default',
  onAvatarChange = vi.fn(),
) {
  return {
    onAvatarChange,
    ...render(
      <AvatarSettings
        displayName="Alice"
        avatarUrl={avatarUrl}
        onAvatarChange={onAvatarChange}
      />,
    ),
  }
}

it('uploads multipart data without forcing a JSON content type', async () => {
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.method).toBe('PUT')
    expect(init?.body).toBeInstanceOf(FormData)
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false)

    const formData = init?.body as FormData
    expect((formData.get('file') as File).name).toBe('avatar.png')

    return json({ avatar_url: '/api/v1/avatars/1?v=new' })
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = renderSettings()
  const file = new File(['image'], 'avatar.png', { type: 'image/png' })

  await user.upload(screen.getByLabelText('Choose an avatar image'), file)
  await user.click(screen.getByRole('button', { name: 'Upload avatar' }))

  await screen.findByText('Avatar updated.')
  expect(fetch).toHaveBeenCalledOnce()
  expect(view.onAvatarChange).toHaveBeenCalledWith('/api/v1/avatars/1?v=new')
})

it.each([
  [new File(['text'], 'avatar.txt', { type: 'text/plain' }), 'Choose a PNG, JPEG or WebP image.'],
  [new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }), 'Choose an image up to 2 MB.'],
])('rejects invalid files before upload', async (file, message) => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  renderSettings()

  fireEvent.change(screen.getByLabelText('Choose an avatar image'), {
    target: { files: [file] },
  })

  expect((await screen.findByRole('alert')).textContent).toBe(message)
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  [413, 'Choose an image up to 2 MB and 25 million pixels.'],
  [415, 'Choose a PNG, JPEG or WebP image.'],
])('shows safe feedback for HTTP %s', async (status, message) => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ detail: 'unsafe detail' }, status)))
  const user = userEvent.setup()
  renderSettings()
  const file = new File(['image'], 'avatar.webp', { type: 'image/webp' })

  await user.upload(screen.getByLabelText('Choose an avatar image'), file)
  await user.click(screen.getByRole('button', { name: 'Upload avatar' }))

  expect((await screen.findByRole('alert')).textContent).toBe(message)
})

it('removes a custom avatar and returns to the default', async () => {
  const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.method).toBe('DELETE')
    return json({ avatar_url: '/api/v1/avatars/default' })
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = renderSettings('/api/v1/avatars/1?v=old')

  await user.click(screen.getByRole('button', { name: 'Remove avatar' }))

  await waitFor(() => {
    expect(view.onAvatarChange).toHaveBeenCalledWith('/api/v1/avatars/default')
  })
  expect(screen.getByText('Avatar removed.')).toBeTruthy()
})
