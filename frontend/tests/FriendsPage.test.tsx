import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

import FriendsPage from '../src/pages/FriendsPage.tsx'
import { json } from './notificationsServer.ts'

const alice = { id: 1, display_name: 'Alice' }
const bob = { id: 2, display_name: 'Bob' }
const carol = { id: 3, display_name: 'Carol' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => {
    resolve = complete
  })

  return { promise, resolve }
}

function relationshipServer() {
  const state = {
    friends: [] as typeof bob[],
    incoming: [] as typeof bob[],
    outgoing: [carol],
    blocked: [bob],
    failure: '',
    failNextRefresh: false,
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'https://testserver').pathname
    if (path === '/api/v1/friends') {
      if (state.failNextRefresh) {
        state.failNextRefresh = false
        return json({ detail: 'Refresh failed' }, 503)
      }

      return json(state.friends)
    }
    if (path === '/api/v1/friends/requests') return json({ incoming: state.incoming, outgoing: state.outgoing })
    if (path === '/api/v1/friends/blocks') return json(state.blocked)
    if (path === '/api/v1/profiles') return json([
      { user_id: 1, display_name: 'Alice' },
      {
        user_id: 2,
        display_name: 'Bob',
        avatar_url: '/api/v1/avatars/2?v=bob',
      },
      { user_id: 3, display_name: 'Carol' },
    ])
    if (state.failure === path) return json({ detail: 'Action failed' }, 409)
    if (path === '/api/v1/friends/unblock/2' && init?.method === 'POST') {
      state.blocked = []
      return json({ status: 'unblocked' })
    }
    if (path === '/api/v1/friends/block/2' && init?.method === 'POST') {
      state.blocked = [bob]
      return json({ status: 'blocked' })
    }
    if (path === '/api/v1/friends/cancel/3' && init?.method === 'POST') {
      state.outgoing = []
      return json({ status: 'cancelled' })
    }
    if (path === '/api/v1/friends/request/3' && init?.method === 'POST') {
      state.outgoing = [carol]
      return json({ status: 'pending' })
    }
    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  return { state, fetch }
}

function page(revision = 0) {
  return <FriendsPage user={alice} presence={{ status: 'ready', onlineIds: new Set() }}
    notificationRevision={revision} onWarning={vi.fn()} />
}

beforeEach(() => window.localStorage.clear())

it('uses server blocks regardless of local storage and supports unblock and block', async () => {
  window.localStorage.setItem('myplaylist-blocked-users-1', '[3]')
  const { state } = relationshipServer()
  const user = userEvent.setup()
  render(page())
  const blocked = await screen.findByRole('heading', { name: 'Blocked users (1)' })
  const blockedSection = blocked.closest('section')!
  expect(within(blockedSection).getByText('Bob')).toBeTruthy()
  expect(blockedSection.querySelector('img')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Add a friend' }))
  await user.type(screen.getByRole('searchbox', { name: 'Search people to add by name' }), 'Bob')
  const addFriendPanel = screen.getByRole('region', { name: 'Add a friend' })
  let bobRow = within(addFriendPanel).getByText('Bob').closest('.friend-row')!
  expect(bobRow.querySelector('img')).toBeNull()

  await user.click(within(blockedSection).getByRole('button', { name: 'Unblock' }))
  await screen.findByRole('heading', { name: 'Blocked users (0)' })
  expect(state.blocked).toEqual([])

  await waitFor(() => {
    bobRow = within(addFriendPanel).getByText('Bob').closest('.friend-row')!
    expect(bobRow.querySelector('img')?.getAttribute('src')).toBe(
      '/api/v1/avatars/2?v=bob',
    )
  })

  await user.click(within(bobRow as HTMLElement).getByRole('button', { name: 'Block' }))
  const blockedAgain = await screen.findByRole('heading', { name: 'Blocked users (1)' })
  const blockedAgainSection = blockedAgain.closest('section')!
  expect(blockedAgainSection.querySelector('img')).toBeNull()

  await waitFor(() => {
    bobRow = within(addFriendPanel).getByText('Bob').closest('.friend-row')!
    expect(bobRow.querySelector('img')).toBeNull()
  })
  expect(window.localStorage.getItem('myplaylist-blocked-users-1')).toBe('[3]')
})

it('shows outgoing requests and cancels them after server success', async () => {
  const { state } = relationshipServer()
  const user = userEvent.setup()
  render(page())
  const outgoing = await screen.findByRole('heading', { name: 'Outgoing requests (1)' })
  await user.click(within(outgoing.closest('section')!).getByRole('button', { name: 'Cancel request' }))
  await screen.findByRole('heading', { name: 'Outgoing requests (0)' })
  expect(state.outgoing).toEqual([])
})

it('refreshes relationship state on notification revisions and focus', async () => {
  const { state } = relationshipServer()
  const view = render(page())
  await screen.findByRole('heading', { name: 'Blocked users (1)' })
  state.blocked = []
  state.outgoing = []
  view.rerender(page(1))
  await screen.findByRole('heading', { name: 'Blocked users (0)' })
  await screen.findByRole('heading', { name: 'Outgoing requests (0)' })
  state.blocked = [bob]
  fireEvent.focus(window)
  await screen.findByRole('heading', { name: 'Blocked users (1)' })
})

it('ignores an initial directory response after a newer refresh completes', async () => {
  const initialProfiles = deferred<Response>()
  let profileRequests = 0
  let blockRequests = 0
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'https://testserver').pathname

    if (path === '/api/v1/friends') return json([])
    if (path === '/api/v1/friends/requests') {
      return json({ incoming: [], outgoing: [] })
    }
    if (path === '/api/v1/friends/blocks') {
      blockRequests += 1
      if (blockRequests === 1) return json([bob])
      return json([])
    }
    if (path === '/api/v1/profiles') {
      profileRequests += 1
      if (profileRequests === 1) return initialProfiles.promise
      return json([{ user_id: 4, display_name: 'New Listener' }])
    }

    throw new Error(`Unexpected request: ${path}`)
  })
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  const view = render(page())

  await waitFor(() => expect(profileRequests).toBe(1))
  view.rerender(page(1))
  await screen.findByRole('heading', { name: 'Blocked users (0)' })
  await user.click(screen.getByRole('button', { name: 'Add a friend' }))
  await user.type(
    screen.getByRole('searchbox', { name: 'Search people to add by name' }),
    'Listener',
  )
  expect(screen.getByText('New Listener')).toBeTruthy()

  await act(async () => {
    initialProfiles.resolve(json([{ user_id: 5, display_name: 'Old Listener' }]))
    await initialProfiles.promise
  })

  expect(screen.getByText('New Listener')).toBeTruthy()
  expect(screen.queryByText('Old Listener')).toBeNull()
})

it('keeps relationship labels after failed mutations', async () => {
  const { state } = relationshipServer()
  state.failure = '/api/v1/friends/unblock/2'
  const user = userEvent.setup()
  render(page())
  const blocked = await screen.findByRole('heading', { name: 'Blocked users (1)' })
  await user.click(within(blocked.closest('section')!).getByRole('button', { name: 'Unblock' }))
  await screen.findByRole('alert', { name: '' })
  expect(screen.getByRole('heading', { name: 'Blocked users (1)' })).toBeTruthy()
  expect(screen.getByText('Blocked')).toBeTruthy()
  state.failure = '/api/v1/friends/cancel/3'
  const outgoing = screen.getByRole('heading', { name: 'Outgoing requests (1)' })
  await user.click(within(outgoing.closest('section')!).getByRole('button', { name: 'Cancel request' }))
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Outgoing requests (1)' })).toBeTruthy())
  expect(screen.getByText('Request sent')).toBeTruthy()
})

it('keeps a successful relationship result when only its refresh fails', async () => {
  const { state } = relationshipServer()
  const user = userEvent.setup()
  render(page())
  const blocked = await screen.findByRole('heading', { name: 'Blocked users (1)' })

  state.failNextRefresh = true
  await user.click(within(blocked.closest('section')!).getByRole('button', { name: 'Unblock' }))

  expect(await screen.findByText('User unblocked.')).toBeTruthy()
  expect(await screen.findByText('Relationship updated, but the latest state could not be refreshed.')).toBeTruthy()
  expect(state.blocked).toEqual([])
  expect(screen.getByRole('heading', { name: 'Blocked users (0)' })).toBeTruthy()
  expect(screen.queryByText('Could not update this relationship.')).toBeNull()
})
