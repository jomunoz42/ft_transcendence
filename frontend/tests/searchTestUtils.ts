import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'

import type { Top10Entry } from '../src/lib/api.ts'
import type { CatalogSong, SongSearchResponse } from '../src/lib/searchApi.ts'

export function song(id: number, title = `Song ${id}`): CatalogSong {
  return {
    id,
    title,
    artist: 'Test Artist',
    album: null,
    provider: 'manual',
    duration_ms: null,
    cover_url: null,
    created_at: '2024-01-01T00:00:00Z',
  }
}

export function result(overrides: Partial<SongSearchResponse> = {}): SongSearchResponse {
  return { items: [song(1)], page: 1, page_size: 20, total: 1, total_pages: 1, ...overrides }
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function mockServer(
  respond: (params: URLSearchParams) => Response | Promise<Response> = () => json(result()),
  initialTop10: Top10Entry[] = [],
) {
  const top10 = [...initialTop10]
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')

    if (url.pathname === '/api/v1/auth/me') {
      return Promise.resolve(json({ id: 1, display_name: 'Listener' }))
    }
    if (url.pathname === '/api/v1/profiles/me') {
      return Promise.resolve(json({ display_name: 'Listener', top10_entries: top10 }))
    }
    if (url.pathname === '/api/v1/profiles/1/top10') {
      const body = JSON.parse(String(init?.body)) as {
        song: CatalogSong & { provider_id: string }
        rank: number
      }
      const entry = { id: top10.length + 1, song_id: 999, rank: body.rank }
      top10.push(entry)
      return Promise.resolve(json(entry, 201))
    }

    const deleteMatch = url.pathname.match(/^\/api\/v1\/profiles\/1\/top10\/(\d+)$/)

    if (deleteMatch && init?.method === 'DELETE') {
      const index = top10.findIndex((entry) => entry.id === Number(deleteMatch[1]))

      if (index >= 0) top10.splice(index, 1)

      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (url.pathname !== '/api/v1/search/songs') throw new Error(`Unexpected URL: ${url}`)

    return Promise.resolve(respond(url.searchParams))
  })

  vi.stubGlobal('fetch', fetch)
  return fetch
}

export function searchCalls(fetch: ReturnType<typeof mockServer>) {
  return fetch.mock.calls.filter(([input]) => String(input).includes('/api/v1/search/songs'))
}

export function lastParams(fetch: ReturnType<typeof mockServer>) {
  const call = searchCalls(fetch).at(-1)

  return new URL(String(call?.[0]), 'http://localhost').searchParams
}

export function button(name: string) {
  return screen.getByRole<HTMLButtonElement>('button', { name })
}

export async function submitSearch(
  user: ReturnType<typeof userEvent.setup>,
  query = 'Result',
) {
  await user.type(screen.getByLabelText('Search title, artist or album'), query)
  await user.click(button('Search'))
}

export function multiPage(params: URLSearchParams) {
  const page = Number(params.get('page'))
  const size = Number(params.get('page_size'))

  return json(result({
    items: [song(page, `Result page ${page}`)],
    page,
    page_size: size,
    total: 21,
    total_pages: Math.ceil(21 / size),
  }))
}
