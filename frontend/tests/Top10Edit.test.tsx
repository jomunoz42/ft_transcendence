import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import HomePage from '../src/pages/HomePage.tsx'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function top10Server() {
  let entries = [{
    id: 41,
    rank: 1,
    song_id: 9,
    song: {
      provider_id: 'spotify-9',
      title: 'Temporary song',
      artist: 'Test artist',
    },
  }]
  let failNextTop10Read = false

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'

    if (path === '/api/v1/profiles/me' && method === 'GET') {
      return json({ display_name: 'Listener' })
    }

    if (path === '/api/v1/profiles/7/top10' && method === 'GET') {
      if (failNextTop10Read) {
        failNextTop10Read = false
        return json({ detail: 'Refresh unavailable' }, 503)
      }

      return json(entries)
    }

    if (path === '/api/v1/friends' && method === 'GET') {
      return json([])
    }

    if (path === '/api/v1/profiles/7/top10/41' && method === 'DELETE') {
      entries = []
      return new Response(null, { status: 204 })
    }

    throw new Error(`Unexpected request: ${method} ${path}`)
  })

  vi.stubGlobal('fetch', fetch)

  return {
    fetch,
    failNextRefresh: () => {
      failNextTop10Read = true
    },
  }
}

async function openEditor() {
  const user = userEvent.setup()

  render(
    <HomePage
      user={{ id: 7, display_name: 'Listener' }}
      presenceStatus="ready"
    />,
  )
  await screen.findByText('Temporary song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))

  return user
}

it('loads detailed Top 10 entries directly and removes one', async () => {
  const server = top10Server()
  const user = await openEditor()

  await user.click(screen.getByRole('button', { name: 'Remove song' }))

  await screen.findByText('Song removed from your Top 10.')
  expect(server.fetch).toHaveBeenCalledWith(
    '/api/v1/profiles/7/top10/41',
    expect.objectContaining({ method: 'DELETE', credentials: 'include' }),
  )
  expect(server.fetch.mock.calls.some(([input]) => {
    return String(input).includes('/api/v1/search/songs')
  })).toBe(false)

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(screen.getByText('Your Top 10 is empty. Add the songs you love.')).toBeTruthy()
  })
})

it('keeps removal success separate from a refresh failure', async () => {
  const server = top10Server()
  const user = await openEditor()

  server.failNextRefresh()
  await user.click(screen.getByRole('button', { name: 'Remove song' }))

  expect(await screen.findByText('Song removed from your Top 10.')).toBeTruthy()
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Refresh unavailable',
  )
  expect(screen.queryByText('Could not remove this song.')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('Your Top 10 is empty. Add the songs you love.')).toBeTruthy()
})
