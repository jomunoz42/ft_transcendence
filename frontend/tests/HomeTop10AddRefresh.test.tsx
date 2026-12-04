import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import HomePage from '../src/pages/HomePage.tsx'
import type { SpotifySong } from '../src/lib/top10Api.ts'

const song: SpotifySong = {
  provider_id: 'spotify-track-1',
  title: 'Night Drive',
  artist: 'Test Artist',
  album: 'City Lights',
  cover_url: null,
  duration_ms: 185_000,
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockServer() {
  let added = false
  let profileReads = 0
  const created = {
    id: 21,
    rank: 1,
    song_id: 42,
    song: { ...song, id: 42, provider: 'spotify' },
  }

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')

    if (url.pathname === '/api/v1/profiles/me') {
      profileReads += 1

      if (profileReads > 1) {
        return json({ detail: 'Profile refresh unavailable' }, 503)
      }

      return json({ display_name: 'Listener' })
    }

    if (url.pathname === '/api/v1/profiles/7/top10' && !init?.method) {
      if (added) return json([created])

      return json([])
    }

    if (url.pathname === '/api/v1/friends') return json([])
    if (url.pathname === '/api/v1/songs/search') return json([song])

    if (url.pathname === '/api/v1/profiles/7/top10' && init?.method === 'POST') {
      added = true
      return json(created)
    }

    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })

  vi.stubGlobal('fetch', fetch)
}

it('keeps a successful Home add when only the refresh fails', async () => {
  mockServer()
  const browser = userEvent.setup()

  render(
    <HomePage
      user={{ id: 7, display_name: 'Listener' }}
      presenceStatus="ready"
    />,
  )

  await browser.click(await screen.findByRole('button', {
    name: /Add a song to your list/,
  }))
  await browser.type(screen.getByLabelText('Song or artist'), 'Night Drive')
  await browser.click(screen.getByRole('button', { name: 'Search' }))
  await browser.click(await screen.findByRole('button', {
    name: 'Add Night Drive by Test Artist to your Top 10',
  }))

  expect(await screen.findByText('Night Drive was added to your Top 10.')).toBeTruthy()
  expect(await screen.findByText('Profile refresh unavailable')).toBeTruthy()
  expect(screen.getByText('Night Drive')).toBeTruthy()
  expect(screen.queryByLabelText('Song or artist')).toBeNull()
})
