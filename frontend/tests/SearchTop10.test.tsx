import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import SearchPage from '../src/pages/SearchPage.tsx'
import type { Top10Entry } from '../src/lib/api.ts'
import type { CatalogSong } from '../src/lib/searchApi.ts'
import { json, result } from './searchTestUtils.ts'

const songs: CatalogSong[] = [
  {
    id: 1,
    title: 'Manual version',
    artist: 'Test Artist',
    album: 'Manual album',
    provider: 'manual',
    provider_id: 'shared-id',
    cover_url: null,
    duration_ms: 180_000,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    title: 'Spotify version',
    artist: 'Test Artist',
    album: 'Spotify album',
    provider: 'spotify',
    provider_id: 'shared-id',
    cover_url: null,
    duration_ms: 181_000,
    created_at: '2026-01-02T00:00:00Z',
  },
]

function entry(id: number, rank: number, song: CatalogSong): Top10Entry {
  return {
    id,
    rank,
    song_id: song.id,
    song,
  }
}

type ServerOptions = {
  failRefreshAfterMutation?: boolean
}

function mockServer(
  initialEntries: Top10Entry[] = [],
  options: ServerOptions = {},
) {
  let entries = [...initialEntries]
  let mutated = false
  let nextEntryId = 100

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')

    if (url.pathname === '/api/v1/search/songs') {
      return json(result({ items: songs, total: songs.length }))
    }

    if (url.pathname === '/api/v1/profiles/1/top10' && !init?.method) {
      if (mutated && options.failRefreshAfterMutation) {
        return json({ detail: 'Refresh unavailable' }, 503)
      }

      return json(entries)
    }

    if (url.pathname === '/api/v1/profiles/1/top10' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { song_id: number; rank: number }
      const selectedSong = songs.find((song) => song.id === body.song_id)

      if (!selectedSong) return json({ detail: 'Song not found' }, 404)

      const created = entry(nextEntryId, body.rank, selectedSong)

      nextEntryId += 1
      entries = [...entries, created]
      mutated = true
      return json(created)
    }

    if (
      url.pathname.startsWith('/api/v1/profiles/1/top10/') &&
      init?.method === 'DELETE'
    ) {
      const entryId = Number(url.pathname.split('/').at(-1))

      entries = entries.filter((item) => item.id !== entryId)
      mutated = true
      return new Response(null, { status: 204 })
    }

    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`)
  })

  vi.stubGlobal('fetch', fetch)
  return fetch
}

function renderSearch() {
  return render(
    <SearchPage
      user={{ id: 1, display_name: 'Listener' }}
      onSessionExpired={vi.fn()}
    />,
  )
}

function row(title: string) {
  const item = screen.getByText(title).closest('li')

  if (!item) throw new Error(`Missing result row for ${title}`)

  return within(item)
}

describe('catalog Top 10 actions', () => {
  it('uses exact song_id even when providers share provider_id', async () => {
    const fetch = mockServer([entry(11, 1, songs[0])])
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('2 songs found')

    expect(await row('Manual version').findByRole('button', {
      name: 'Remove from Top 10',
    })).toBeTruthy()
    const addButton = await row('Spotify version').findByRole('button', {
      name: 'Add to Top 10',
    })

    await browser.click(addButton)
    await screen.findByText('Spotify version was added to your Top 10.')

    const addCall = fetch.mock.calls.find(([input, init]) => {
      return String(input).endsWith('/api/v1/profiles/1/top10') &&
        init?.method === 'POST'
    })

    expect(JSON.parse(String(addCall?.[1]?.body))).toEqual({
      song_id: 2,
      rank: 2,
    })
    expect(await row('Spotify version').findByRole('button', {
      name: 'Remove from Top 10',
    })).toBeTruthy()
  })

  it('removes the entry with the exact Top 10 entry id', async () => {
    const fetch = mockServer([entry(44, 1, songs[1])])
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('2 songs found')
    await browser.click(await row('Spotify version').findByRole('button', {
      name: 'Remove from Top 10',
    }))
    await screen.findByText('Spotify version was removed from your Top 10.')

    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/profiles/1/top10/44',
      expect.objectContaining({ method: 'DELETE' }),
    )
  })

  it('hides add actions when all ten ranks are occupied', async () => {
    const fullTop10 = Array.from({ length: 10 }, (_, index) => {
      return {
        id: index + 10,
        rank: index + 1,
        song_id: index + 10,
      }
    })

    mockServer(fullTop10)
    renderSearch()
    await screen.findByText('2 songs found')

    expect(screen.queryByRole('button', { name: 'Add to Top 10' })).toBeNull()
  })

  it('keeps a successful removal when only the refresh fails', async () => {
    mockServer(
      [entry(44, 1, songs[1])],
      { failRefreshAfterMutation: true },
    )
    const browser = userEvent.setup()

    renderSearch()
    await screen.findByText('2 songs found')
    await browser.click(await row('Spotify version').findByRole('button', {
      name: 'Remove from Top 10',
    }))

    expect(await screen.findByText('Spotify version was removed from your Top 10.'))
      .toBeTruthy()
    await waitFor(() => expect(screen.getByRole('alert').textContent)
      .toContain('Refresh unavailable'))
    expect(row('Spotify version').getByRole('button', {
      name: 'Add to Top 10',
    })).toBeTruthy()
  })
})
