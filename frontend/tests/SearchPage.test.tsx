import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SearchPage from '../src/pages/SearchPage.tsx'
import type { SpotifySong } from '../src/lib/top10Api.ts'

const spotifySongs: SpotifySong[] = [
  {
    provider_id: 'spotify-1',
    title: 'Boate Azul - Ao Vivo',
    artist: 'Bruno & Marrone',
    album: 'Acústico - Ao Vivo',
    cover_url: 'https://images.example/boate-azul.jpg',
    duration_ms: 346_000,
  },
  {
    provider_id: 'spotify-2',
    title: 'Boate',
    artist: 'Tz da Coronel',
    album: 'Lado Mau',
    cover_url: null,
    duration_ms: 218_000,
  },
]

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockSearchServer(
  respond: (
    params: URLSearchParams,
    init?: RequestInit,
  ) => Response | Promise<Response> = () => json(spotifySongs),
) {
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')

    if (url.pathname !== '/api/v1/songs/search') {
      throw new Error(`Unexpected URL: ${url}`)
    }

    return Promise.resolve(respond(url.searchParams, init))
  })

  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('Spotify song search', () => {
  it('uses the same Spotify search as the Home picker', async () => {
    const fetch = mockSearchServer()
    const user = userEvent.setup()

    render(<SearchPage onSessionExpired={vi.fn()} />)

    await user.type(screen.getByLabelText('Song or artist'), '  boate  ')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await screen.findByText('Boate Azul - Ao Vivo')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('Bruno & Marrone · Acústico - Ao Vivo')).toBeTruthy()
    expect(screen.getByText('5:46')).toBeTruthy()
    expect(screen.getByRole('presentation').getAttribute('src')).toBe(
      'https://images.example/boate-azul.jpg',
    )
    expect(screen.queryByRole('button', { name: /to your Top 10/ })).toBeNull()

    const requestUrl = new URL(String(fetch.mock.calls[0][0]), 'http://localhost')

    expect(requestUrl.pathname).toBe('/api/v1/songs/search')
    expect(requestUrl.searchParams.get('q')).toBe('boate')
    expect(fetch.mock.calls[0][1]?.credentials).toBe('include')
  })

  it('rejects an empty search without calling the backend', async () => {
    const fetch = mockSearchServer()
    const user = userEvent.setup()

    render(<SearchPage onSessionExpired={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(screen.getByRole('alert').textContent).toContain(
      'Enter a song or artist',
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows safe errors returned by the Spotify endpoint', async () => {
    mockSearchServer(() => json({ detail: 'Spotify is temporarily unavailable' }, 503))
    const user = userEvent.setup()

    render(<SearchPage onSessionExpired={vi.fn()} />)
    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Spotify is temporarily unavailable',
    )
    expect(screen.queryByRole('list', { name: 'Spotify search results' })).toBeNull()
  })

  it('returns expired sessions to the app', async () => {
    mockSearchServer(() => json({ detail: 'Not authenticated' }, 401))
    const onSessionExpired = vi.fn()
    const user = userEvent.setup()

    render(<SearchPage onSessionExpired={onSessionExpired} />)
    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('aborts an active Spotify search when leaving the page', async () => {
    const fetch = mockSearchServer(() => new Promise<Response>(() => undefined))
    const user = userEvent.setup()
    const view = render(<SearchPage onSessionExpired={vi.fn()} />)

    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce())

    view.unmount()

    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })
})
