import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import HomePage from '../src/pages/HomePage.tsx'

it('removes an existing Top 10 entry through its delete endpoint', async () => {
  let entries = [{
    id: 41,
    rank: 1,
    song_id: 9,
    song: { title: 'Temporary song', artist: 'Test artist' },
  }]
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname

    if (path === '/api/v1/profiles/me') {
      return new Response(JSON.stringify({
        display_name: 'Listener',
        top10_entries: entries,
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
  await user.click(screen.getByRole('button', { name: 'Remove song' }))

  await screen.findByText('Song removed from your Top 10.')
  expect(fetch).toHaveBeenCalledWith('/api/v1/profiles/7/top10/41', expect.objectContaining({
    method: 'DELETE',
    credentials: 'include',
  }))
  expect(fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.getByText('Your Top 10 is empty. Add the songs you love.')).toBeTruthy())
})

it('persists a new manual song through the Top 10 entry endpoint', async () => {
  let entries: Array<{
    id: number
    rank: number
    song_id: number
    song: { title: string; artist: string }
  }> = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname

    if (path === '/api/v1/profiles/me') {
      return new Response(JSON.stringify({
        display_name: 'Listener',
        top10_entries: entries,
      }), { headers: { 'Content-Type': 'application/json' } })
    }

    if (path === '/api/v1/profiles/7/top10' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as {
        rank: number
        song: { title: string; artist: string; provider: string; provider_id: string }
      }
      entries = [{
        id: 42,
        rank: body.rank,
        song_id: 10,
        song: { title: body.song.title, artist: body.song.artist },
      }]
      return new Response(JSON.stringify(entries[0]), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()

  render(<HomePage user={{ id: 7, display_name: 'Listener' }} presenceStatus="ready" />)
  await screen.findByText('Your Top 10 is empty. Add the songs you love.')
  expect(screen.queryByRole('button', { name: 'Add your first song' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /Add a song to your list/ }))
  await user.click(screen.getByRole('button', { name: /Add a song$/ }))
  await user.type(screen.getByPlaceholderText('Song title'), 'Saved song')
  await user.type(screen.getByPlaceholderText('Artist'), 'Saved artist')
  await user.click(screen.getByRole('button', { name: 'Save Top 10' }))

  expect(await screen.findByText('Saved song')).toBeTruthy()
  const addCall = fetch.mock.calls.find(([input, init]) => {
    return String(input).includes('/api/v1/profiles/7/top10') && init?.method === 'POST'
  })
  const body = JSON.parse(String(addCall?.[1]?.body))
  expect(body.rank).toBe(1)
  expect(body.song).toMatchObject({
    provider: 'manual',
    title: 'Saved song',
    artist: 'Saved artist',
  })
})
