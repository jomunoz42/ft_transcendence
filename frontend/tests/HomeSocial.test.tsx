import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import HomePage from '../src/pages/HomePage.tsx'
import type { ProfileData } from '../src/lib/api.ts'

const owner = { id: 7, display_name: 'Owner' }
const comment = { id: 11, author_id: 8, body: 'Visitor comment' }
const ownComment = { id: 12, author_id: 7, body: 'Owner reply' }

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function homeServer() {
  let profile: ProfileData = {
    display_name: 'Owner',
    top10_entries: [{ id: 1, rank: 1, song_id: 1, song: { title: 'Favorite song', artist: 'Artist' } }],
    comments: [comment, ownComment],
    reactions: [
      { id: 21, author_id: 8, reaction: 'like' },
      { id: 22, author_id: 9, reaction: 'like' },
      { id: 23, author_id: 10, reaction: 'dislike' },
    ],
  }
  let failDelete = false
  let profileReads = 0
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'

    if (path === '/api/v1/profiles/me' && method === 'GET') {
      profileReads += 1
      return json(profile)
    }
    if (path === '/api/v1/profiles/7/top10' && method === 'GET') {
      return json(profile.top10_entries ?? [])
    }
    if (path === '/api/v1/friends' && method === 'GET') {
      return json([])
    }
    if (path === '/api/v1/profiles/7/comments/11' && method === 'DELETE') {
      if (failDelete) {
        failDelete = false
        return json({ detail: 'Action not permitted' }, 403)
      }
      profile = { ...profile, comments: profile.comments?.filter((item) => item.id !== 11) }
      return json(null)
    }
    throw new Error(`Unexpected request: ${method} ${path}`)
  })
  vi.stubGlobal('fetch', fetch)

  return {
    fetch,
    profileReads: () => profileReads,
    failNextDelete: () => { failDelete = true },
    receiveActivity: () => {
      profile = {
        ...profile,
        comments: [{ id: 13, author_id: 9, body: 'New comment' }, ...(profile.comments ?? [])],
        reactions: [...(profile.reactions ?? []), { id: 24, author_id: 11, reaction: 'like' }],
      }
    },
  }
}

function showHome(revision = 0) {
  return <HomePage user={owner} presenceStatus="ready" notificationRevision={revision} />
}

it('shows received comments and reaction totals from the owner profile', async () => {
  const server = homeServer()
  render(showHome())

  expect(await screen.findByText('Visitor comment')).toBeTruthy()
  expect(screen.getByText('Favorite song')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Like · 2' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: 'Dislike · 1' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: 'Delete comment 11' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Edit comment 11' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit comment 12' })).toBeTruthy()
  expect(server.fetch.mock.calls.filter(([path]) => String(path).endsWith('/reactions'))).toHaveLength(0)
  expect(server.profileReads()).toBe(1)
})

it('lets the owner moderate a received comment and reloads server state after success', async () => {
  const server = homeServer()
  const user = userEvent.setup()
  render(showHome())
  await screen.findByText('Visitor comment')

  server.failNextDelete()
  await user.click(screen.getByRole('button', { name: 'Delete comment 11' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Action not permitted')
  expect(screen.getByText('Visitor comment')).toBeTruthy()
  expect(server.profileReads()).toBe(1)

  await user.click(screen.getByRole('button', { name: 'Delete comment 11' }))
  await waitFor(() => expect(screen.queryByText('Visitor comment')).toBeNull())
  expect(server.profileReads()).toBe(2)
  expect(screen.getByText('Favorite song')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Like · 2' })).toBeTruthy()
})

it('refreshes comments and reaction totals when a notification arrives', async () => {
  const server = homeServer()
  const view = render(showHome())
  await screen.findByText('Visitor comment')
  server.receiveActivity()

  view.rerender(showHome(1))
  expect(await screen.findByText('New comment')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Like · 3' })).toBeTruthy()
  expect(screen.getByText('Favorite song')).toBeTruthy()
  expect(server.profileReads()).toBe(2)
})
