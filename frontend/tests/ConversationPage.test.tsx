import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'

import ConversationPage from '../src/pages/ConversationPage.tsx'
import { FriendRow } from '../src/components/friends/FriendRow.tsx'
import { currentPath } from '../src/app/routes.tsx'
import { json } from './notificationsServer.ts'

const alice = { id: 1, display_name: 'Alice' }
const peer = { id: 2, display_name: 'Bob', avatar_url: null }
const expired = vi.fn()

function message(id: number, senderId: number, body: string) {
  return { id, sender_id: senderId, recipient_id: senderId === 1 ? 2 : 1, body, created_at: `2026-11-30T12:00:0${id}Z` }
}

function page(messages: ReturnType<typeof message>[], nextBeforeId: number | null = null, canSend = true) {
  return { participant: peer, can_send: canSend, messages: [...messages].reverse(), next_before_id: nextBeforeId }
}

beforeEach(() => {
  expired.mockClear()
  window.history.replaceState({}, '', '/messages/2')
})

it('offers a conversation link from an accepted friend and restores its route', () => {
  render(<FriendRow profile={{ user_id: 2, display_name: 'Bob' }} presence={{ status: 'ready', onlineIds: new Set() }} relationship="friend" working={false} onAction={() => {}} />)
  expect(screen.getByRole('link', { name: 'Message' }).getAttribute('href')).toBe('/messages/2')
  expect(currentPath()).toBe('/messages/2')
})

it('opens an empty friend conversation, sends, refreshes on a revision, and restores history after remount', async () => {
  let history: ReturnType<typeof message>[] = []
  const fetch = vi.fn(async (_input: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      expect(JSON.parse(String(init.body))).toEqual({ body: 'Hello Bob' })
      const saved = message(1, 1, 'Hello Bob')
      history.push(saved)
      return json(saved, 201)
    }
    return json(page(history))
  })
  vi.stubGlobal('fetch', fetch)
  const view = render(<ConversationPage user={alice} peerId={2} messagesRevision={0} onSessionExpired={expired} />)
  expect(await screen.findByText('No messages yet.')).toBeTruthy()
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Message' }), '  Hello Bob  ')
  await user.keyboard('{Enter}')
  expect(await screen.findByText('Hello Bob')).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Message' })).toHaveProperty('value', '')

  history = [...history, message(2, 2, 'Hi Alice')]
  view.rerender(<ConversationPage user={alice} peerId={2} messagesRevision={1} onSessionExpired={expired} />)
  expect(await screen.findByText('Hi Alice')).toBeTruthy()
  expect(screen.getAllByText('Hello Bob')).toHaveLength(1)
  view.unmount()
  render(<ConversationPage user={alice} peerId={2} messagesRevision={1} onSessionExpired={expired} />)
  expect(await screen.findByText('Hi Alice')).toBeTruthy()
  expect(screen.getByText('Hello Bob')).toBeTruthy()
})

it('loads older messages once and renders message markup as text', async () => {
  const fetch = vi.fn(async (input: string) => json(input.includes('before_id=2')
    ? page([message(1, 2, '<script>hello</script>')])
    : page([message(2, 1, 'Recent')], 2)))
  vi.stubGlobal('fetch', fetch)
  render(<ConversationPage user={alice} peerId={2} messagesRevision={0} onSessionExpired={expired} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Load older messages' }))
  expect(await screen.findByText('<script>hello</script>')).toBeTruthy()
  expect(document.querySelector('script')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Load older messages' })).toBeNull()
  expect(within(screen.getByRole('list', { name: 'Messages' })).getAllByRole('listitem')).toHaveLength(2)
})

it('rejects invalid input and preserves the draft when the server rejects a send', async () => {
  let reject = false
  const fetch = vi.fn(async (_input: string, init?: RequestInit) => {
    if (init?.method === 'POST') return json({ detail: 'Not friend' }, 403)
    return json(page([], null, !reject))
  })
  vi.stubGlobal('fetch', fetch)
  render(<ConversationPage user={alice} peerId={2} messagesRevision={0} onSessionExpired={expired} />)
  const user = userEvent.setup()
  await screen.findByText('No messages yet.')
  const input = screen.getByRole('textbox', { name: 'Message' })
  await user.type(input, '   ')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(await screen.findByText('Enter a message between 1 and 1000 characters.')).toBeTruthy()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
  await user.clear(input)
  await user.type(input, 'Keep this draft')
  reject = true
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(await screen.findByText('Message was not confirmed. Check the conversation before trying again.')).toBeTruthy()
  expect(input).toHaveProperty('value', 'Keep this draft')
  await waitFor(() => expect(screen.getByText('You must be friends to send messages.')).toBeTruthy())
})

it('hides blocked history and retries after a failed read', async () => {
  let blocked = true
  const fetch = vi.fn(async () => blocked
    ? json({ detail: 'unblock first' }, 409)
    : json(page([message(1, 2, 'Restored')])))
  vi.stubGlobal('fetch', fetch)
  render(<ConversationPage user={alice} peerId={2} messagesRevision={0} onSessionExpired={expired} />)
  expect(await screen.findByText('Unblock this person to view your conversation.')).toBeTruthy()
  blocked = false
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Restored')).toBeTruthy()
})


it('renders a participant header and distinct incoming and outgoing bubbles', async () => {
  const conversation = {
    ...page([
      message(1, 2, 'From Bob'),
      message(2, 1, 'From Alice'),
    ]),
    participant: {
      ...peer,
      avatar_url: '/api/v1/avatars/2?v=chat',
    },
  }

  vi.stubGlobal('fetch', vi.fn(async () => json(conversation)))
  render(
    <ConversationPage
      user={alice}
      peerId={2}
      messagesRevision={0}
      onSessionExpired={expired}
    />,
  )

  expect(await screen.findByRole('heading', { name: 'Bob' })).toBeTruthy()

  const avatar = document.querySelector('.conversation-avatar img')
  expect(avatar?.getAttribute('src')).toBe('/api/v1/avatars/2?v=chat')

  const incoming = screen.getByText('From Bob').closest('li')
  const outgoing = screen.getByText('From Alice').closest('li')

  expect(incoming?.classList.contains('conversation-own')).toBe(false)
  expect(outgoing?.classList.contains('conversation-own')).toBe(true)
  expect(screen.getByRole('button', { name: 'Send message' })).toBeTruthy()
})
