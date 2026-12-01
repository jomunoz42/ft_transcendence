import {
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import NotificationBell from '../src/components/NotificationBell.tsx'
import {
  notification,
  notificationsServer,
} from './notificationsServer.ts'

it('marks a message notification read in its active focused conversation', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
  const message = notification(1, {
    actor_id: 5,
    event_type: 'message.created',
    message: 'New message from Bob.',
  })
  const { fetch } = notificationsServer([message])

  render(
    <NotificationBell
      revision={1}
      activeConversationId={5}
      connectionStatus="ready"
      onSessionExpired={vi.fn()}
    />,
  )

  await screen.findByRole('button', { name: 'Notifications, 0 unread' })
  await waitFor(() => {
    const reads = fetch.mock.calls.filter(([url, init]) => {
      return String(url).endsWith('/1/read') && init?.method === 'POST'
    })
    expect(reads).toHaveLength(1)
  })
})
