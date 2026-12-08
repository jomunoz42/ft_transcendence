import { vi } from 'vitest'
import type { UserNotification } from '../src/lib/notificationsApi.ts'

export function notification(id: number, overrides: Partial<UserNotification> = {}): UserNotification {
  return {
    id, actor_id: 5, event_type: 'comment.created', message: `Notification ${id}`,
    created_at: '2026-11-22T12:30:00+00:00', read_at: null, ...overrides,
  }
}

export function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

export function notificationsServer(initial: UserNotification[] = []) {
  const server = {
    items: initial, listStatus: 200, readStatus: 200, markAllStatus: 200,
    // Held after the bulk UPDATE so a test can act before the response arrives.
    markAllResponse: null as Promise<unknown> | null,
    readResponse: null as Promise<unknown> | null,
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://testserver')
    if (url.pathname === '/api/v1/auth/session') return json({ authenticated: true })
    if (url.pathname === '/api/v1/auth/me') return json({ id: 1, display_name: 'Alice' })
    if (url.pathname === '/api/v1/notifications/unread-count') {
      return json({ unread_count: server.items.filter((item) => item.read_at === null).length })
    }
    if (url.pathname === '/api/v1/notifications') {
      if (server.listStatus !== 200) return json({ detail: 'Test error' }, server.listStatus)
      const offset = Number(url.searchParams.get('offset'))
      const limit = Number(url.searchParams.get('limit'))
      return json(server.items.slice(offset, offset + limit))
    }
    if (url.pathname === '/api/v1/notifications/read-all' && init?.method === 'POST') {
      if (server.markAllStatus !== 200) return json({ detail: 'Test error' }, server.markAllStatus)
      const updatedCount = server.items.filter((item) => item.read_at === null).length
      server.items = server.items.map((item) => {
        if (item.read_at !== null) return item
        return { ...item, read_at: '2026-11-22T13:00:00+00:00' }
      })
      if (server.markAllResponse) await server.markAllResponse
      return json({ updated_count: updatedCount })
    }
    const match = url.pathname.match(/^\/api\/v1\/notifications\/(\d+)\/read$/)
    if (match && init?.method === 'POST') {
      if (server.readStatus !== 200) return json({ detail: 'Test error' }, server.readStatus)
      server.items = server.items.map((item) => item.id === Number(match[1])
        ? { ...item, read_at: '2026-11-22T13:00:00+00:00' } : item)
      if (server.readResponse) await server.readResponse
      return json(server.items.find((item) => item.id === Number(match[1])))
    }
    throw new Error(`Unexpected request: ${url.pathname}`)
  })
  vi.stubGlobal('fetch', fetch)
  return { server, fetch }
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
