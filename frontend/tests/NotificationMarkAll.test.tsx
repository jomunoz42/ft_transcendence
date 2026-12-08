import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import NotificationBell from '../src/components/NotificationBell.tsx'
import { deferred, notification, notificationsServer } from './notificationsServer.ts'

function renderBell(onSessionExpired = vi.fn()) {
  const view = render(<NotificationBell revision={0} connectionStatus="ready" onSessionExpired={onSessionExpired} />)
  return {
    signal(revision: number) {
      view.rerender(
        <NotificationBell revision={revision} connectionStatus="ready" onSessionExpired={onSessionExpired} />,
      )
    },
  }
}

async function openNotifications(count: number) {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: `Notifications, ${count} unread` }))
  const markAll = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark all as read' })
  await waitFor(() => expect(markAll.disabled).toBe(false))
  return { user, markAll }
}

it('marks every notification as read with one bulk request', async () => {
  const { fetch } = notificationsServer([notification(2), notification(1)])
  renderBell()
  const { user, markAll } = await openNotifications(2)

  await user.click(markAll)

  await screen.findByRole('button', { name: 'Notifications, 0 unread' })
  expect(screen.queryByRole('button', { name: /Mark as read:/ })).toBeNull()
  expect(screen.getAllByText('Read')).toHaveLength(2)
  expect(fetch.mock.calls.filter(([url, init]) => {
    return String(url).endsWith('/notifications/read-all') && init?.method === 'POST'
  })).toHaveLength(1)
})

it('keeps unread notifications and allows retry when the bulk request fails', async () => {
  const { server } = notificationsServer([notification(1)])
  server.markAllStatus = 500
  renderBell()
  const { user, markAll } = await openNotifications(1)

  await user.click(markAll)

  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    'Could not mark all notifications as read. Please try again.',
  )
  await waitFor(() => expect(markAll.disabled).toBe(false))
  expect(screen.getByText('Unread')).toBeTruthy()

  server.markAllStatus = 200
  await user.click(markAll)
  await screen.findByRole('button', { name: 'Notifications, 0 unread' })
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps a notification that arrives over the socket while the bulk read is pending', async () => {
  const { server } = notificationsServer([notification(1)])
  const response = deferred<void>()
  server.markAllResponse = response.promise
  const bell = renderBell()
  const { user, markAll } = await openNotifications(1)

  await user.click(markAll)
  await screen.findByRole('button', { name: 'Marking all as read…' })
  // The bulk UPDATE has run; this notification is inserted after it.
  server.items = [notification(2, { message: 'Arrived during bulk read' }), ...server.items]
  bell.signal(1)
  await act(async () => response.resolve())

  await screen.findByRole('button', { name: 'Notifications, 1 unread' })
  expect(await screen.findByRole('button', { name: 'Mark as read: Arrived during bulk read' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Mark as read: Notification 1' })).toBeNull()
})

it('ends the session when the bulk read returns 401', async () => {
  const { server, fetch } = notificationsServer([notification(1)])
  server.markAllStatus = 401
  const expired = vi.fn()
  renderBell(expired)
  const { user, markAll } = await openNotifications(1)

  // An expired session rejects every request, including the refresh that follows.
  server.listStatus = 401
  await user.click(markAll)

  await waitFor(() => expect(expired).toHaveBeenCalled())
  expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/notifications/read-all'))).toBe(true)
  expect(screen.queryByText('Notification 1')).toBeNull()
  expect(screen.queryByText('Could not mark all notifications as read. Please try again.')).toBeNull()
})

it('does not allow single and bulk reads at the same time', async () => {
  const { server, fetch } = notificationsServer([notification(2), notification(1)])
  const bulk = deferred<void>()
  server.markAllResponse = bulk.promise
  renderBell()
  const { user, markAll } = await openNotifications(2)

  await user.click(markAll)
  await screen.findByRole('button', { name: 'Marking all as read…' })
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as read: Notification 1' }).disabled).toBe(true)
  await act(async () => bulk.resolve())
  await screen.findByRole('button', { name: 'Notifications, 0 unread' })

  server.items = [notification(3)]
  server.markAllResponse = null
  const single = deferred<void>()
  server.readResponse = single.promise
  await user.click(screen.getByRole('button', { name: 'Refresh' }))
  await user.click(await screen.findByRole('button', { name: 'Mark as read: Notification 3' }))
  const markAllAgain = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark all as read' })
  expect(markAllAgain.disabled).toBe(true)
  await act(async () => single.resolve())
  await screen.findByRole('button', { name: 'Notifications, 0 unread' })

  const reads = fetch.mock.calls.filter(([url, init]) => init?.method === 'POST' && /\/read(-all)?$/.test(String(url)))
  expect(reads.map(([url]) => new URL(String(url), 'https://testserver').pathname)).toEqual([
    '/api/v1/notifications/read-all', '/api/v1/notifications/3/read',
  ])
})
