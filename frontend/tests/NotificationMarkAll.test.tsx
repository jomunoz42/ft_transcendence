import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import NotificationBell from '../src/components/NotificationBell.tsx'
import { notification, notificationsServer } from './notificationsServer.ts'

function renderBell() {
  render(<NotificationBell revision={0} connectionStatus="ready" onSessionExpired={vi.fn()} />)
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
