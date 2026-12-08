import { useEffect, useRef, useState } from 'react'

import { ApiError } from '../lib/api.ts'
import {
  fetchNotifications, markAllNotificationsRead, markNotificationRead, MAX_NOTIFICATION_OFFSET,
  NOTIFICATION_PAGE_SIZE, type UserNotification,
} from '../lib/notificationsApi.ts'

type NotificationState = {
  items: UserNotification[]
  unreadCount: number | null
  hasMore: boolean
  revision: number
  loading: boolean
  error: string
}


export default function useNotifications(revision: number, onSessionExpired: () => void) {
  const [page, setPage] = useState({ offset: 0, revision })
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [readingId, setReadingId] = useState<number | null>(null)
  const [readingAll, setReadingAll] = useState(false)
  const [actionError, setActionError] = useState('')
  const [state, setState] = useState<NotificationState>({
    items: [], unreadCount: null, hasMore: false, revision, loading: true, error: '',
  })
  const loadRequest = useRef<AbortController | null>(null)
  const readRequest = useRef<AbortController | null>(null)

  let offset = 0
  if (page.revision === revision) offset = page.offset

  useEffect(() => {
    if (readingId !== null || readingAll) return
    const request = new AbortController()
    loadRequest.current = request
    setState((previous) => ({ ...previous, loading: true, error: '' }))

    void fetchNotifications(offset, request.signal).then((result) => {
      if (request.signal.aborted) return
      setState((previous) => {
        let items = result.items

        if (offset > 0 && previous.revision === revision) {
          const loadedIds = new Set(previous.items.map((item) => item.id))
          const olderItems = result.items.filter((item) => !loadedIds.has(item.id))
          items = [...previous.items, ...olderItems]
        }

        return { ...result, items, revision, loading: false, error: '' }
      })
    }).catch((error: unknown) => {
      if (request.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        setState({ items: [], unreadCount: null, hasMore: false, revision, loading: false, error: '' })
        onSessionExpired()
        return
      }
      setState((previous) => {
        let items: UserNotification[] = []
        if (previous.revision === revision) items = previous.items

        return {
          ...previous,
          items,
          unreadCount: null, revision, loading: false,
          error: 'Could not refresh notifications. Please try again.',
        }
      })
    })

    return () => request.abort()
  }, [offset, revision, refreshVersion, readingId, readingAll, onSessionExpired])

  useEffect(() => () => {
    loadRequest.current?.abort()
    readRequest.current?.abort()
  }, [])

  function retry() {
    setActionError('')
    setRefreshVersion((value) => value + 1)
  }

  function refresh() {
    setPage({ offset: 0, revision })
    retry()
  }

  function newest() {
    refresh()
  }

  async function markRead(id: number) {
    if (readRequest.current !== null || state.loading) return
    const item = state.items.find((item) => item.id === id)
    if (!item || item.read_at !== null) return

    loadRequest.current?.abort()
    const request = new AbortController()
    readRequest.current = request
    setReadingId(id)
    setActionError('')
    try {
      const updated = await markNotificationRead(id, request.signal)
      if (request.signal.aborted) return
      setState((previous) => {
        let unreadCount = previous.unreadCount
        if (unreadCount !== null) unreadCount = Math.max(0, unreadCount - 1)

        return {
          ...previous,
          unreadCount,
          items: previous.items.map((item) => {
            if (item.id === id) return { ...item, read_at: updated.read_at }
            return item
          }),
        }
      })
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        setState((previous) => ({ ...previous, items: [], unreadCount: null }))
        onSessionExpired()
      } else {
        setActionError('Could not mark this notification as read. Please try again.')
      }
    } finally {
      if (!request.signal.aborted) {
        readRequest.current = null

        setState((previous) => ({ ...previous, loading: true }))
        setReadingId(null)
      }
    }
  }

  async function markAllRead() {
    if (readRequest.current !== null || state.loading) return
    if (state.unreadCount === null || state.unreadCount === 0) return

    loadRequest.current?.abort()
    const request = new AbortController()
    readRequest.current = request
    setReadingAll(true)
    setActionError('')
    try {
      await markAllNotificationsRead(request.signal)
      if (request.signal.aborted) return
      const readAt = new Date().toISOString()
      setState((previous) => {
        const items = previous.items.map((item) => {
          if (item.read_at !== null) return item
          return { ...item, read_at: readAt }
        })
        return { ...previous, items, unreadCount: 0 }
      })
    } catch (error) {
      if (request.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        setState((previous) => ({ ...previous, items: [], unreadCount: null }))
        onSessionExpired()
      } else {
        setActionError('Could not mark all notifications as read. Please try again.')
      }
    } finally {
      if (!request.signal.aborted) {
        readRequest.current = null
        setState((previous) => ({ ...previous, loading: true }))
        setReadingAll(false)
      }
    }
  }

  const currentRevision = state.revision === revision
  const loadingMore = currentRevision && state.loading && offset > 0

  function older() {
    if (state.loading || !state.hasMore) return
    if (state.error) {
      retry()
      return
    }
    const nextOffset = Math.min(MAX_NOTIFICATION_OFFSET, offset + NOTIFICATION_PAGE_SIZE)
    setPage({ offset: nextOffset, revision })
  }

  let items: UserNotification[] = []
  if (currentRevision) items = state.items

  return {
    items,
    unreadCount: state.unreadCount,
    loading: !currentRevision || (state.loading && offset === 0),
    loadingMore,
    error: state.error,
    actionError,
    readingId,
    readingAll,
    hasOlder: currentRevision && state.hasMore && offset < MAX_NOTIFICATION_OFFSET,
    refresh,
    retry,
    newest,
    older,
    markRead,
    markAllRead,
  }
}
