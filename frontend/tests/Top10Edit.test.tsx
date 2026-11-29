import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import HomePage from '../src/pages/HomePage.tsx'

it('hydrates and removes an entry returned without nested song details', async () => {
  let entries = [{ id: 41, rank: 1, song_id: 9 }]
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname

    if (path === '/api/v1/profiles/me') {
      return new Response(JSON.stringify({
        display_name: 'Listener',
        top10_entries: entries,
      }), { headers: { 'Content-Type': 'application/json' } })
    }
    if (path === '/api/v1/search/songs') {
      return new Response(JSON.stringify({
        items: [{
          id: 9,
          title: 'Temporary song',
          artist: 'Test artist',
          album: null,
          provider: 'manual',
          cover_url: null,
          duration_ms: null,
          created_at: '2026-11-29T12:00:00Z',
        }],
        page: 1,
        page_size: 100,
        total: 1,
        total_pages: 1,
      }), { headers: { 'Content-Type': 'application/json' } })
    }
    if (path === '/api/v1/profiles/7/top10/41' && init?.method === 'DELETE') {
      entries = []
      return new Response(null, { status: 204 })
    }

    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${path}`)
  })

  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()

  render(<HomePage user={{ id: 7, display_name: 'Listener' }} presenceStatus="ready" />)
  await screen.findByText('Temporary song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))
  expect(screen.queryByPlaceholderText('Song title')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Remove song' }))

  await screen.findByText('Song removed from your Top 10.')
  expect(fetch).toHaveBeenCalledWith('/api/v1/profiles/7/top10/41', expect.objectContaining({
    method: 'DELETE',
    credentials: 'include',
  }))
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => {
    expect(screen.getByText('Your Top 10 is empty. Add the songs you love.')).toBeTruthy()
  })
})
