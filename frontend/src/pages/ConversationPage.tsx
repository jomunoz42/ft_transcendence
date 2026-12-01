import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'

import ConversationView from '../components/ConversationView.tsx'
import { ApiError, getErrorMessage, type User } from '../lib/api.ts'
import {
  getConversation,
  mergeMessages,
  sendMessage,
  type PrivateMessage,
} from '../lib/messagesApi.ts'

type Props = {
  user: User
  peerId: number
  messagesRevision: number
  onSessionExpired: () => void
}

function conversationError(reason: unknown) {
  if (reason instanceof ApiError) {
    if (reason.status === 404) return 'This conversation is unavailable.'
    if (reason.status === 409) return 'Unblock this person to view your conversation.'
  }

  return getErrorMessage(reason, 'Could not load this conversation.')
}

export default function ConversationPage({
  user,
  peerId,
  messagesRevision,
  onSessionExpired,
}: Props) {
  const [name, setName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [messages, setMessages] = useState<PrivateMessage[]>([])
  const [canSend, setCanSend] = useState(false)
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [olderLoading, setOlderLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [sendError, setSendError] = useState('')
  const [draft, setDraft] = useState('')
  const latestRequest = useRef(0)
  const mounted = useRef(true)
  const historyStarted = useRef(false)

  const loadLatest = useCallback(async () => {
    const request = ++latestRequest.current

    try {
      const page = await getConversation(peerId)

      if (!mounted.current || request !== latestRequest.current) return

      setName(page.participant.display_name)
      setAvatarUrl(page.participant.avatar_url)
      setCanSend(page.can_send)
      setMessages((current) => mergeMessages(current, page.messages))

      if (!historyStarted.current) {
        setNextBeforeId(page.next_before_id)
        historyStarted.current = true
      }

      setLoadError('')
    } catch (reason) {
      if (!mounted.current || request !== latestRequest.current) return
      if (reason instanceof ApiError && reason.status === 401) onSessionExpired()

      if (reason instanceof ApiError && (reason.status === 404 || reason.status === 409)) {
        setMessages([])
        setCanSend(false)
        setNextBeforeId(null)
        historyStarted.current = false
      }

      setLoadError(conversationError(reason))
    } finally {
      if (mounted.current && request === latestRequest.current) setLoading(false)
    }
  }, [peerId, onSessionExpired])

  useEffect(() => {
    const mountedState = mounted
    const requestCounter = latestRequest

    mounted.current = true
    void Promise.resolve().then(() => {
      if (mountedState.current) return loadLatest()
    })

    return () => {
      mountedState.current = false
      requestCounter.current++
    }
  }, [loadLatest, messagesRevision])

  useEffect(() => {
    function refreshOnFocus() {
      void loadLatest()
    }

    window.addEventListener('focus', refreshOnFocus)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadLatest()
    }, 15_000)

    return () => {
      window.removeEventListener('focus', refreshOnFocus)
      window.clearInterval(interval)
    }
  }, [loadLatest])

  async function loadOlder() {
    if (nextBeforeId === null || olderLoading) return

    const request = latestRequest.current
    setOlderLoading(true)
    setLoadError('')

    try {
      const page = await getConversation(peerId, nextBeforeId)

      if (!mounted.current || request !== latestRequest.current) return

      setCanSend(page.can_send)
      setMessages((current) => mergeMessages(current, page.messages))
      setNextBeforeId(page.next_before_id)
    } catch (reason) {
      if (!mounted.current || request !== latestRequest.current) return
      if (reason instanceof ApiError && reason.status === 401) onSessionExpired()

      if (reason instanceof ApiError && (reason.status === 404 || reason.status === 409)) {
        setMessages([])
        setCanSend(false)
        setNextBeforeId(null)
        historyStarted.current = false
      }

      setLoadError(conversationError(reason))
    } finally {
      if (mounted.current) setOlderLoading(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending || !canSend) return

    const body = draft.trim()
    const length = Array.from(body).length

    if (length < 1 || length > 1000) {
      setSendError('Enter a message between 1 and 1000 characters.')
      return
    }

    setSending(true)
    setSendError('')

    try {
      const saved = await sendMessage(peerId, body)

      if (!mounted.current) return

      setMessages((current) => mergeMessages(current, [saved]))
      setDraft('')
    } catch (reason) {
      if (!mounted.current) return
      if (reason instanceof ApiError && reason.status === 401) onSessionExpired()
      if (reason instanceof ApiError && reason.status === 403) setCanSend(false)

      if (reason instanceof ApiError && (reason.status === 404 || reason.status === 409)) {
        setCanSend(false)
        setMessages([])
        setNextBeforeId(null)
        historyStarted.current = false
      }

      setSendError('Message was not confirmed. Check the conversation before trying again.')
      void loadLatest()
    } finally {
      if (mounted.current) setSending(false)
    }
  }

  function changeDraft(nextDraft: string) {
    setDraft(nextDraft)
    setSendError('')
  }

  return (
    <ConversationView
      userId={user.id}
      name={name}
      avatarUrl={avatarUrl}
      messages={messages}
      canSend={canSend}
      hasOlderMessages={nextBeforeId !== null}
      loading={loading}
      olderLoading={olderLoading}
      sending={sending}
      loadError={loadError}
      sendError={sendError}
      draft={draft}
      onRetry={loadLatest}
      onLoadOlder={loadOlder}
      onDraftChange={changeDraft}
      onSubmit={submit}
    />
  )
}
