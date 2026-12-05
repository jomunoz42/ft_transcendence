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

it('waits for the authoritative Top 10 before opening the editor', async () => {
  let resolveEntries!: (response: Response) => void
  const entriesResponse = new Promise<Response>((resolve) => {
    resolveEntries = resolve
  })
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/v1/profiles/me') return json({ display_name: 'Listener' })
    if (path === '/api/v1/profiles/7/top10') return entriesResponse
    if (path === '/api/v1/friends') return json([])
    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = render(<HomePage user={{ id: 7, display_name: 'Listener' }} presenceStatus="ready" />)

  const edit = screen.getByRole('button', { name: 'Edit list' })
  expect(edit).toHaveProperty('disabled', true)
  await user.click(edit)
  expect(view.container.querySelector('.top10-editor')).toBeNull()
  expect(screen.getByText('Loading your Top 10…')).toBeTruthy()

  resolveEntries(json([{ id: 41, rank: 1, song_id: 9, song: {
    provider_id: 'spotify-9', title: 'Saved song', artist: 'Test artist',
  } }]))
  await screen.findByText('Saved song')
  expect(edit).toHaveProperty('disabled', false)
  await user.click(edit)
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove song' })).toBeTruthy()
  expect(screen.getByText('Saved song')).toBeTruthy()
})

it('closes Edit during a delayed profile reload and uses the latest entries', async () => {
  let releaseReload!: (response: Response) => void
  const pendingReload = new Promise<Response>((resolve) => {
    releaseReload = resolve
  })
  let top10Reads = 0
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/v1/profiles/me') return json({ display_name: 'Listener' })
    if (path === '/api/v1/friends') return json([])
    if (path === '/api/v1/profiles/7/top10') {
      top10Reads += 1
      if (top10Reads === 1) return json([{ id: 41, rank: 1, song_id: 9, song: {
        provider_id: 'old', title: 'Old song', artist: 'Artist',
      } }])
      return pendingReload
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const account = { id: 7, display_name: 'Listener' }
  const view = render(<HomePage user={account} presenceStatus="ready" notificationRevision={0} />)

  await screen.findByText('Old song')
  const edit = screen.getByRole('button', { name: 'Edit list' })
  expect(edit).toHaveProperty('disabled', false)
  view.rerender(<HomePage user={account} presenceStatus="ready" notificationRevision={1} />)
  await screen.findByText('Loading your Top 10…')
  expect(edit).toHaveProperty('disabled', true)
  await user.click(edit)
  expect(view.container.querySelector('.top10-editor')).toBeNull()

  releaseReload(json([{ id: 42, rank: 1, song_id: 10, song: {
    provider_id: 'new', title: 'New song', artist: 'Artist',
  } }]))
  await screen.findByText('New song')
  expect(edit).toHaveProperty('disabled', false)
  await user.click(edit)
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()
  expect(screen.getByText('New song')).toBeTruthy()
  expect(screen.queryByText('Old song')).toBeNull()
})

it('suspends an already-open editor and replaces its draft after an external reload', async () => {
  let releaseReload!: (response: Response) => void
  const pendingReload = new Promise<Response>((resolve) => { releaseReload = resolve })
  let reads = 0
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/v1/profiles/me') return json({ display_name: 'Listener' })
    if (path === '/api/v1/friends') return json([])
    if (path === '/api/v1/profiles/7/top10' && !init?.method) {
      reads += 1
      return reads === 1
        ? json([{ id: 41, rank: 1, song_id: 9, song: { title: 'Old song', artist: 'Artist' } }])
        : pendingReload
    }
    if (path === '/api/v1/profiles/7/top10/52' && init?.method === 'DELETE') {
      return new Response(null, { status: 204 })
    }
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const account = { id: 7, display_name: 'Listener' }
  const view = render(<HomePage user={account} presenceStatus="ready" notificationRevision={0} />)

  await screen.findByText('Old song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()

  view.rerender(<HomePage user={account} presenceStatus="ready" notificationRevision={1} />)
  await screen.findByText('Loading your Top 10…')
  expect(view.container.querySelector('.top10-editor')).toBeNull()
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true)
  expect(fetch.mock.calls.filter(([path, init]) => init?.method === 'DELETE' && String(path).includes('/top10/'))).toHaveLength(0)

  releaseReload(json([{ id: 52, rank: 1, song_id: 12, song: { title: 'Latest song', artist: 'Artist' } }]))
  await screen.findByText('Latest song')
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()
  expect(screen.queryByText('Old song')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Remove song' }))
  expect(fetch).toHaveBeenCalledWith('/api/v1/profiles/7/top10/52', expect.objectContaining({ method: 'DELETE' }))
  expect(fetch.mock.calls.some(([path]) => String(path).endsWith('/top10/41'))).toBe(false)
})

it('keeps controls locked until the newest overlapping profile request completes', async () => {
  let releaseSocial!: (response: Response) => void
  let releaseExternal!: (response: Response) => void
  const pendingSocial = new Promise<Response>((resolve) => { releaseSocial = resolve })
  const pendingExternal = new Promise<Response>((resolve) => { releaseExternal = resolve })
  let reads = 0
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/v1/profiles/me') return json({
      display_name: 'Listener',
      comments: [{ id: 11, author_id: 8, body: 'Visitor comment' }],
    })
    if (path === '/api/v1/friends') return json([])
    if (path === '/api/v1/profiles/7/comments/11' && init?.method === 'DELETE') {
      return new Response(null, { status: 204 })
    }
    if (path === '/api/v1/profiles/7/top10' && !init?.method) {
      reads += 1
      if (reads === 1) return json([{ id: 41, rank: 1, song_id: 9, song: { title: 'Old song', artist: 'Artist' } }])
      return reads === 2 ? pendingSocial : pendingExternal
    }
    throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const account = { id: 7, display_name: 'Listener' }
  const view = render(<HomePage user={account} presenceStatus="ready" notificationRevision={0} />)

  await screen.findByText('Old song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))
  await user.click(screen.getByRole('button', { name: 'Delete comment 11' }))
  await waitFor(() => expect(reads).toBe(2))
  view.rerender(<HomePage user={account} presenceStatus="ready" notificationRevision={1} />)
  await waitFor(() => expect(reads).toBe(3))

  releaseSocial(json([{ id: 42, rank: 1, song_id: 10, song: { title: 'Stale song', artist: 'Artist' } }]))
  await waitFor(() => expect(screen.getByText('Loading your Top 10…')).toBeTruthy())
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true)
  expect(view.container.querySelector('.top10-editor')).toBeNull()

  releaseExternal(json([{ id: 53, rank: 1, song_id: 13, song: { title: 'Newest song', artist: 'Artist' } }]))
  await screen.findByText('Newest song')
  expect(screen.queryByText('Stale song')).toBeNull()
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove song' })).toBeTruthy()
})

it('keeps a failed read closed but allows editing a successfully loaded empty Top 10', async () => {
  let fail = true
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    if (path === '/api/v1/profiles/me') return json({ display_name: 'Listener' })
    if (path === '/api/v1/profiles/7/top10') {
      return fail ? json({ detail: 'Top 10 unavailable' }, 503) : json([])
    }
    if (path === '/api/v1/friends') return json([])
    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = render(<HomePage user={{ id: 7, display_name: 'Listener' }} presenceStatus="ready" />)

  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Top 10 unavailable')
  expect(screen.getByRole('button', { name: 'Edit list' })).toHaveProperty('disabled', true)
  expect(view.container.querySelector('.top10-editor')).toBeNull()

  fail = false
  view.rerender(<HomePage user={{ id: 7, display_name: 'Listener' }} presenceStatus="ready" notificationRevision={1} />)
  await screen.findByText('Your Top 10 is empty. Add the songs you love.')
  const edit = screen.getByRole('button', { name: 'Edit list' })
  expect(edit).toHaveProperty('disabled', false)
  await user.click(edit)
  expect(view.container.querySelector('.top10-editor')).toBeTruthy()
})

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

it('persists multiple rank swaps through stable entry IDs', async () => {
  const entries = [
    {
      id: 41,
      rank: 1,
      song_id: 9,
      song: { provider_id: 'spotify-9', title: 'First song', artist: 'Artist' },
    },
    {
      id: 42,
      rank: 2,
      song_id: 10,
      song: { provider_id: 'spotify-10', title: 'Second song', artist: 'Artist' },
    },
    {
      id: 43,
      rank: 3,
      song_id: 11,
      song: { provider_id: 'spotify-11', title: 'Third song', artist: 'Artist' },
    },
  ]
  const moveCalls: Array<{ entryId: number; rank: number }> = []
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'

    if (path === '/api/v1/profiles/me' && method === 'GET') {
      return json({ display_name: 'Listener' })
    }

    if (path === '/api/v1/profiles/7/top10' && method === 'GET') {
      const orderedEntries = [...entries]
      orderedEntries.sort((first, second) => first.rank - second.rank)
      return json(orderedEntries)
    }

    if (path === '/api/v1/friends' && method === 'GET') {
      return json([])
    }

    const match = path.match(/^\/api\/v1\/profiles\/7\/top10\/(\d+)$/)

    if (match && method === 'POST') {
      const entryId = Number(match[1])
      const body = JSON.parse(String(init?.body)) as { rank: number }
      const movedEntry = entries.find((entry) => entry.id === entryId)
      const displacedEntry = entries.find((entry) => entry.rank === body.rank)

      if (!movedEntry) {
        throw new Error(`Unknown entry ID: ${entryId}`)
      }

      const oldRank = movedEntry.rank

      if (displacedEntry) {
        displacedEntry.rank = oldRank
      }

      movedEntry.rank = body.rank
      moveCalls.push({ entryId, rank: body.rank })

      return json(movedEntry)
    }

    throw new Error(`Unexpected request: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = render(
    <HomePage
      user={{ id: 7, display_name: 'Listener' }}
      presenceStatus="ready"
    />,
  )

  await screen.findByText('First song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))
  await user.click(screen.getAllByRole('button', { name: 'Move song up' })[2])
  await user.click(screen.getAllByRole('button', { name: 'Move song up' })[1])
  await user.click(screen.getByRole('button', { name: 'Save Top 10' }))

  expect(await screen.findByText('Top 10 saved.')).toBeTruthy()
  expect(moveCalls).toEqual([
    { entryId: 43, rank: 1 },
    { entryId: 41, rank: 2 },
  ])
  expect(entries.map((entry) => entry.id).sort()).toEqual([41, 42, 43])
  expect([...view.container.querySelectorAll('.song-info strong')].map((item) => item.textContent)).toEqual([
    'Third song',
    'First song',
    'Second song',
  ])
})

it('reloads the persisted order after a partial save failure', async () => {
  const entries = [
    {
      id: 41,
      rank: 1,
      song_id: 9,
      song: { provider_id: 'spotify-9', title: 'First song', artist: 'Artist' },
    },
    {
      id: 42,
      rank: 2,
      song_id: 10,
      song: { provider_id: 'spotify-10', title: 'Second song', artist: 'Artist' },
    },
    {
      id: 43,
      rank: 3,
      song_id: 11,
      song: { provider_id: 'spotify-11', title: 'Third song', artist: 'Artist' },
    },
  ]
  const moveCalls: Array<{ entryId: number; rank: number }> = []
  let moveAttempts = 0
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'

    if (path === '/api/v1/profiles/me' && method === 'GET') {
      return json({ display_name: 'Listener' })
    }

    if (path === '/api/v1/profiles/7/top10' && method === 'GET') {
      const orderedEntries = [...entries]
      orderedEntries.sort((first, second) => first.rank - second.rank)
      return json(orderedEntries)
    }

    if (path === '/api/v1/friends' && method === 'GET') {
      return json([])
    }

    const match = path.match(/^\/api\/v1\/profiles\/7\/top10\/(\d+)$/)

    if (match && method === 'POST') {
      moveAttempts += 1

      if (moveAttempts === 2) {
        return json({ detail: 'Second swap failed' }, 409)
      }

      const entryId = Number(match[1])
      const body = JSON.parse(String(init?.body)) as { rank: number }
      const movedEntry = entries.find((entry) => entry.id === entryId)
      const displacedEntry = entries.find((entry) => entry.rank === body.rank)

      if (!movedEntry) {
        throw new Error(`Unknown entry ID: ${entryId}`)
      }

      const oldRank = movedEntry.rank

      if (displacedEntry) {
        displacedEntry.rank = oldRank
      }

      movedEntry.rank = body.rank
      moveCalls.push({ entryId, rank: body.rank })

      return json(movedEntry)
    }

    throw new Error(`Unexpected request: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = render(
    <HomePage
      user={{ id: 7, display_name: 'Listener' }}
      presenceStatus="ready"
    />,
  )

  await screen.findByText('First song')
  await user.click(screen.getByRole('button', { name: 'Edit list' }))
  await user.click(screen.getAllByRole('button', { name: 'Move song up' })[2])
  await user.click(screen.getAllByRole('button', { name: 'Move song up' })[1])
  await user.click(screen.getByRole('button', { name: 'Save Top 10' }))

  expect(await screen.findByText('Second swap failed')).toBeTruthy()
  expect(moveCalls).toEqual([{ entryId: 43, rank: 1 }])
  expect(screen.getByRole('button', { name: 'Save Top 10' })).toBeTruthy()
  expect([...view.container.querySelectorAll('.top10-edit-song strong')].map((item) => item.textContent)).toEqual([
    'Third song',
    'Second song',
    'First song',
  ])
})
