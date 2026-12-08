import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import MemberProfilePage from '../src/pages/ProfilePage.tsx'
import type { ProfileComment, ProfileData, ProfileReaction } from '../src/lib/api.ts'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function server(options: {
  viewerId?: number
  ownerId?: number
  visible?: boolean
  comments?: ProfileComment[]
  reactions?: ProfileReaction[]
} = {}) {
  const viewerId = options.viewerId ?? 2
  const ownerId = options.ownerId ?? 1
  let comments = options.comments ?? []
  let reactions = options.reactions ?? []
  let nextFailure: { method: string, path: string, status: number } | null = null
  const calls: { method: string, path: string, body?: unknown }[] = []

  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) as unknown : undefined
    calls.push({ method, path, body })

    if (nextFailure && nextFailure.method === method && nextFailure.path === path) {
      const { status } = nextFailure
      nextFailure = null
      return json({ detail: 'Action not permitted' }, status)
    }

    if (path === `/api/v1/profiles/${ownerId}` && method === 'GET') {
      const profile: ProfileData = { display_name: 'Alice', bio: 'A list' }
      if (options.visible !== false) {
        profile.top10_entries = []
        profile.comments = comments
        profile.reactions = reactions
      }
      return json(profile)
    }

    if (path === `/api/v1/profiles/${ownerId}/reactions`) {
      if (method === 'POST') {
        reactions = [{ id: 8, author_id: viewerId, author_name: null, reaction: (body as { reaction: 'like' | 'dislike' }).reaction },
          ...reactions.filter((reaction) => reaction.author_id !== viewerId)]
        return json(reactions[0])
      }
      if (method === 'DELETE') {
        reactions = reactions.filter((reaction) => reaction.author_id !== viewerId)
        return json(null)
      }
    }

    if (path === `/api/v1/profiles/${ownerId}/comments` && method === 'POST') {
      const comment = { id: 11, author_id: viewerId, author_name: null, body: (body as { body: string }).body }
      comments = [comment, ...comments]
      return json(comment)
    }

    const match = path.match(new RegExp(`^/api/v1/profiles/${ownerId}/comments/(\\d+)$`))
    if (match) {
      const id = Number(match[1])
      if (method === 'POST') {
        comments = comments.map((comment) => comment.id === id
          ? { ...comment, body: (body as { body: string }).body }
          : comment)
        return json(comments.find((comment) => comment.id === id))
      }
      if (method === 'DELETE') {
        comments = comments.filter((comment) => comment.id !== id)
        return json(null)
      }
    }
    throw new Error(`Unexpected request: ${method} ${path}`)
  })

  vi.stubGlobal('fetch', fetch)
  render(<MemberProfilePage user={{ id: viewerId, display_name: 'Viewer' }} userId={ownerId} />)

  return {
    calls,
    failNext: (method: string, path: string, status: number) => {
      nextFailure = { method, path, status }
    },
  }
}

it('creates, changes and removes a reaction using refreshed profile totals', async () => {
  const api = server({ reactions: [{ id: 4, author_id: 3, author_name: null, reaction: 'like' }] })
  const user = userEvent.setup()
  expect(await screen.findByRole('button', { name: 'Like · 1' })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Like · 1' }))
  await screen.findByRole('button', { name: 'Like · 2', pressed: true })
  await user.click(screen.getByRole('button', { name: 'Dislike · 0' }))
  await screen.findByRole('button', { name: 'Dislike · 1', pressed: true })
  expect(screen.getByRole('button', { name: 'Like · 1' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Remove reaction' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove reaction' })).toBeNull())
  expect(screen.getByRole('button', { name: 'Dislike · 0' })).toBeTruthy()

  expect(api.calls.filter((call) => call.path.endsWith('/reactions'))).toEqual([
    { method: 'POST', path: '/api/v1/profiles/1/reactions', body: { reaction: 'like' } },
    { method: 'POST', path: '/api/v1/profiles/1/reactions', body: { reaction: 'dislike' } },
    { method: 'DELETE', path: '/api/v1/profiles/1/reactions', body: undefined },
  ])
  expect(api.calls.filter((call) => call.method === 'GET')).toHaveLength(4)
})

it('keeps the previous reaction and shows an error when the server rejects an update', async () => {
  const api = server({ reactions: [{ id: 8, author_id: 2, author_name: null, reaction: 'like' }] })
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'Like · 1', pressed: true })
  api.failNext('POST', '/api/v1/profiles/1/reactions', 403)
  await user.click(screen.getByRole('button', { name: 'Dislike · 0' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Action not permitted')
  expect(screen.getByRole('button', { name: 'Like · 1', pressed: true })).toBeTruthy()
})

it('distinguishes a successful reaction from a failed profile refresh', async () => {
  const api = server()
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'Like · 0' })
  api.failNext('GET', '/api/v1/profiles/1', 503)
  await user.click(screen.getByRole('button', { name: 'Like · 0' }))
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent', 'Reaction changed, but the page could not refresh. Reload to see the latest totals.',
  )
  expect(screen.getByRole('button', { name: 'Like · 0', pressed: false })).toBeTruthy()
})

it('lets an author edit their comment and renders submitted markup as text', async () => {
  const api = server({ comments: [{ id: 5, author_id: 2, author_name: null, body: 'Original' }] })
  const user = userEvent.setup()
  await screen.findByText('Original')
  await user.click(screen.getByRole('button', { name: 'Edit comment 5' }))
  const field = screen.getByRole('textbox', { name: 'Edit your comment' })
  await user.clear(field)
  await user.type(field, '<img src=x onerror=alert(1)>')
  await user.click(screen.getByRole('button', { name: 'Save comment' }))
  expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy()
  expect(document.querySelector('.comment-item img')).toBeNull()
  expect(api.calls.find((call) => call.path.endsWith('/comments/5') && call.method === 'POST')?.body)
    .toEqual({ body: '<img src=x onerror=alert(1)>' })
})

it('preserves the edit and original text after a rejected request', async () => {
  const api = server({ comments: [{ id: 5, author_id: 2, author_name: null, body: 'Original' }] })
  const user = userEvent.setup()
  await screen.findByText('Original')
  await user.click(screen.getByRole('button', { name: 'Edit comment 5' }))
  await user.type(screen.getByRole('textbox', { name: 'Edit your comment' }), ' changed')
  api.failNext('POST', '/api/v1/profiles/1/comments/5', 404)
  await user.click(screen.getByRole('button', { name: 'Save comment' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Action not permitted')
  expect(screen.getByRole('textbox', { name: 'Edit your comment' })).toHaveProperty('value', 'Original changed')
  expect(api.calls.filter((call) => call.method === 'GET')).toHaveLength(1)
})

it('lets the Top 10 owner moderate but not edit another author’s comment', async () => {
  server({ viewerId: 1, comments: [{ id: 5, author_id: 2, author_name: null, body: 'Guest comment' }] })
  const user = userEvent.setup()
  await screen.findByText('Guest comment')
  expect(screen.queryByRole('button', { name: 'Edit comment 5' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Like · 0' })).toHaveProperty('disabled', true)
  await user.click(screen.getByRole('button', { name: 'Delete comment 5' }))
  await waitFor(() => expect(screen.queryByText('Guest comment')).toBeNull())
})

it('hides other users’ controls and preserves comments after rejected moderation', async () => {
  const api = server({ viewerId: 3, comments: [{ id: 5, author_id: 2, author_name: null, body: 'Guest comment' }] })
  await screen.findByText('Guest comment')
  expect(screen.queryByRole('button', { name: 'Delete comment 5' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit comment 5' })).toBeNull()
  expect(api.calls.filter((call) => call.method !== 'GET')).toHaveLength(0)
})

it('uses profile visibility to hide reactions and comment controls', async () => {
  server({ visible: false })
  expect(await screen.findByText('Comments are unavailable for this Top 10.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Like ·/ })).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Write a comment' })).toBeNull()
})

it('preserves comment creation and deletion, including failed deletion', async () => {
  const api = server()
  const user = userEvent.setup()
  await screen.findByText('No comments yet.')
  await user.type(screen.getByRole('textbox', { name: 'Write a comment' }), 'Hello')
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  await screen.findByText('Hello')
  api.failNext('DELETE', '/api/v1/profiles/1/comments/11', 403)
  await user.click(screen.getByRole('button', { name: 'Delete comment 11' }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Action not permitted')
  expect(screen.getByText('Hello')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Delete comment 11' }))
  await screen.findByText('No comments yet.')
})
