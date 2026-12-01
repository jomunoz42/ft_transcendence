import {
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import NotificationBell from '../src/components/NotificationBell.tsx'
import {
  notification,
  notificationsServer,
} from './notificationsServer.ts'

it('keeps a failed message notification unread without automatic retries', async () => {
  const message = notification(1, {
    actor_id: 5,
    event_type: 'message.created',
    message: 'New message from Bob.',
  })
  const { server, fetch } = notificationsServer([message])
  server.readStatus = 500

  render(
    <NotificationBell
      revision={1}
      connectionStatus="ready"
      onSessionExpired={vi.fn()}
    />,
  )

  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
  await user.click(screen.getByRole('button', { name: 'Mark as read: New message from Bob.' }))
  await screen.findByRole('alert')
  await waitFor(() => {
    const listReads = fetch.mock.calls.filter(([url]) => {
      return String(url).includes('/api/v1/notifications?')
    })
    expect(listReads.length).toBeGreaterThanOrEqual(2)
  })

  const readPosts = fetch.mock.calls.filter(([url, init]) => {
    return String(url).endsWith('/1/read') && init?.method === 'POST'
  })
  expect(readPosts).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy()
})
