import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SearchPage from '../src/pages/SearchPage.tsx'
import type { Top10Entry } from '../src/lib/api.ts'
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

function entry(id: number, rank: number, song: SpotifySong): Top10Entry {
  return { id, rank, song_id: id, song }
}

function mockSearchServer(
  initialEntries: Top10Entry[] = [],
  respond: (
    params: URLSearchParams,
    init?: RequestInit,
  ) => Response | Promise<Response> = () => json(spotifySongs),
) {
  let entries = [...initialEntries]
  let nextId = 100

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')

    if (url.pathname === '/api/v1/profiles/me') {
      return json({ display_name: 'Listener' })
    }

    if (url.pathname === '/api/v1/profiles/1/top10' && !init?.method) {
      return json(entries)
    }

    if (url.pathname === '/api/v1/songs/search') {
      return respond(url.searchParams, init)
    }

    if (url.pathname === '/api/v1/profiles/1/top10' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        song: SpotifySong
        rank: number
      }
      const created = entry(nextId, body.rank, body.song)

      nextId += 1
      entries = [...entries, created]
      return json(created)
    }

    if (
      url.pathname.startsWith('/api/v1/profiles/1/top10/') &&
      init?.method === 'DELETE'
    ) {
      const entryId = Number(url.pathname.split('/').at(-1))

      entries = entries.filter((item) => item.id !== entryId)
      return new Response(null, { status: 204 })
    }

    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })

  vi.stubGlobal('fetch', fetch)
  return fetch
}

function renderSearch(onSessionExpired = vi.fn()) {
  return render(
    <SearchPage
      user={{ id: 1, display_name: 'Listener' }}
      onSessionExpired={onSessionExpired}
    />,
  )
}

async function search(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Song or artist'), '  boate  ')
  await user.click(screen.getByRole('button', { name: 'Search' }))
  await screen.findByText('Boate Azul - Ao Vivo')
}

function resultRow(title: string) {
  const row = screen.getByText(title).closest('li')

  if (!row) throw new Error(`Missing result row for ${title}`)

  return within(row)
}

function spotifyCalls(fetch: ReturnType<typeof mockSearchServer>) {
  return fetch.mock.calls.filter(([input]) => {
    return String(input).includes('/api/v1/songs/search')
  })
}

describe('Spotify song search', () => {
  it('uses Spotify and reflects current Top 10 membership', async () => {
    const fetch = mockSearchServer([entry(11, 1, spotifySongs[0])])
    const user = userEvent.setup()

    renderSearch()
    await search(user)

    expect(resultRow('Boate Azul - Ao Vivo').getByRole('button', {
      name: 'Remove from Top 10',
    })).toBeTruthy()
    expect(resultRow('Boate').getByRole('button', {
      name: 'Add to Top 10',
    })).toBeTruthy()
    expect(screen.getByText('Bruno & Marrone · Acústico - Ao Vivo')).toBeTruthy()
    expect(screen.getByText('5:46')).toBeTruthy()

    const call = spotifyCalls(fetch)[0]
    const requestUrl = new URL(String(call[0]), 'http://localhost')

    expect(requestUrl.searchParams.get('q')).toBe('boate')
    expect(call[1]?.credentials).toBe('include')
  })

  it('adds a result to the first available rank', async () => {
    const fetch = mockSearchServer([entry(11, 2, spotifySongs[0])])
    const user = userEvent.setup()

    renderSearch()
    await search(user)
    await user.click(resultRow('Boate').getByRole('button', {
      name: 'Add to Top 10',
    }))

    await screen.findByText('Boate was added to your Top 10.')
    expect(resultRow('Boate').getByRole('button', {
      name: 'Remove from Top 10',
    })).toBeTruthy()

    const addCall = fetch.mock.calls.find(([input, init]) => {
      return (
        String(input).endsWith('/api/v1/profiles/1/top10') &&
        init?.method === 'POST'
      )
    })
    const body = JSON.parse(String(addCall?.[1]?.body))

    expect(addCall?.[1]?.method).toBe('POST')
    expect(body.rank).toBe(1)
    expect(body.song.provider_id).toBe('spotify-2')
  })

  it('removes a result already present in the Top 10', async () => {
    const fetch = mockSearchServer([entry(11, 1, spotifySongs[0])])
    const user = userEvent.setup()

    renderSearch()
    await search(user)
    await user.click(resultRow('Boate Azul - Ao Vivo').getByRole('button', {
      name: 'Remove from Top 10',
    }))

    await screen.findByText('Boate Azul - Ao Vivo was removed from your Top 10.')
    expect(resultRow('Boate Azul - Ao Vivo').getByRole('button', {
      name: 'Add to Top 10',
    })).toBeTruthy()
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/profiles/1/top10/11',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('does not offer add actions when the Top 10 is full', async () => {
    const fullTop10 = Array.from({ length: 10 }, (_, index) => {
      return entry(index + 1, index + 1, {
        provider_id: `existing-${index}`,
        title: `Existing ${index}`,
        artist: 'Existing artist',
      })
    })
    const user = userEvent.setup()

    mockSearchServer(fullTop10)
    renderSearch()
    await search(user)

    expect(screen.queryByRole('button', { name: 'Add to Top 10' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove from Top 10' })).toBeNull()
  })

  it('rejects an empty search without calling Spotify', async () => {
    const fetch = mockSearchServer()
    const user = userEvent.setup()

    renderSearch()
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect(screen.getByRole('alert').textContent).toContain(
      'Enter a song or artist',
    )
    expect(spotifyCalls(fetch)).toHaveLength(0)
  })

  it('shows safe Spotify errors', async () => {
    mockSearchServer([], () => {
      return json({ detail: 'Spotify is temporarily unavailable' }, 503)
    })
    const user = userEvent.setup()

    renderSearch()
    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Spotify is temporarily unavailable',
    )
  })

  it('returns expired Spotify sessions to the app', async () => {
    mockSearchServer([], () => json({ detail: 'Not authenticated' }, 401))
    const onSessionExpired = vi.fn()
    const user = userEvent.setup()

    renderSearch(onSessionExpired)
    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce())
  })

  it('aborts an active Spotify search when leaving the page', async () => {
    const fetch = mockSearchServer([], () => {
      return new Promise<Response>(() => undefined)
    })
    const user = userEvent.setup()
    const view = renderSearch()

    await user.type(screen.getByLabelText('Song or artist'), 'boate')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(spotifyCalls(fetch)).toHaveLength(1))

    const call = spotifyCalls(fetch)[0]

    view.unmount()

    expect(call[1]?.signal?.aborted).toBe(true)
  })
})
