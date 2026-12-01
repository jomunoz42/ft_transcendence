import {
  type FormEvent,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react'

import Link from './Link.tsx'
import { initialsFor } from '../lib/format.ts'
import type { PrivateMessage } from '../lib/messagesApi.ts'

type ConversationViewProps = {
  userId: number
  name: string
  avatarUrl: string | null
  messages: PrivateMessage[]
  canSend: boolean
  hasOlderMessages: boolean
  loading: boolean
  olderLoading: boolean
  sending: boolean
  loadError: string
  sendError: string
  draft: string
  onRetry: () => void
  onLoadOlder: () => void
  onDraftChange: (draft: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

type MessageBubbleProps = {
  message: PrivateMessage
  userId: number
  participantName: string
}

function messageTime(createdAt: string) {
  return new Date(createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function hideBrokenAvatar(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.hidden = true
}

function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return

  event.preventDefault()
  event.currentTarget.form?.requestSubmit()
}

function MessageBubble({
  message,
  userId,
  participantName,
}: MessageBubbleProps) {
  let className = 'conversation-message'
  let author = participantName

  if (message.sender_id === userId) {
    className += ' conversation-own'
    author = 'You'
  }

  return (
    <li className={className}>
      <div className="conversation-bubble">
        <strong>{author}</strong>
        <p>{message.body}</p>
        <time dateTime={message.created_at}>
          {messageTime(message.created_at)}
        </time>
      </div>
    </li>
  )
}

export default function ConversationView({
  userId,
  name,
  avatarUrl,
  messages,
  canSend,
  hasOlderMessages,
  loading,
  olderLoading,
  sending,
  loadError,
  sendError,
  draft,
  onRetry,
  onLoadOlder,
  onDraftChange,
  onSubmit,
}: ConversationViewProps) {
  let conversationTitle = 'Private conversation'
  let conversationStatus = 'Private conversation'
  let olderButtonLabel = 'Load older messages'
  let sendButtonLabel = 'Send message'
  let messagePlaceholder = 'Write a message'
  let participantInitials = 'MP'

  if (name) {
    conversationTitle = name
    messagePlaceholder = 'Message ' + name
    participantInitials = initialsFor(name)
  }

  if (loading) {
    conversationStatus = 'Loading messages…'
  } else if (!canSend) {
    conversationStatus = 'Messaging unavailable'
  }

  if (olderLoading) {
    olderButtonLabel = 'Loading older messages…'
  }

  if (sending) {
    sendButtonLabel = 'Sending…'
  }

  return (
    <section
      className="card conversation-card"
      aria-label="Private conversation"
    >
      <header className="conversation-header">
        <Link
          to="/friends"
          className="conversation-back"
          aria-label="Back to friends"
        >
          <span aria-hidden="true">←</span>
        </Link>

        <span className="conversation-avatar" aria-hidden="true">
          <span>{participantInitials}</span>

          {avatarUrl && (
            <img
              src={avatarUrl}
              alt=""
              onError={hideBrokenAvatar}
            />
          )}
        </span>

        <div className="conversation-heading">
          <h2>{conversationTitle}</h2>
          <p>{conversationStatus}</p>
        </div>
      </header>

      <div className="conversation-thread">
        {loading && (
          <p className="conversation-state" role="status">
            Loading conversation…
          </p>
        )}

        {loadError && (
          <p role="alert" className="form-error conversation-error">
            {loadError}
            <button
              type="button"
              className="button button-outline"
              onClick={onRetry}
            >
              Retry
            </button>
          </p>
        )}

        {hasOlderMessages && (
          <button
            type="button"
            className="conversation-older"
            disabled={olderLoading}
            onClick={onLoadOlder}
          >
            {olderButtonLabel}
          </button>
        )}

        <ol className="conversation-messages" aria-label="Messages">
          {!loading && !loadError && messages.length === 0 && (
            <li className="conversation-empty">
              <strong>No messages yet.</strong>
              <span>Send a message to start the conversation.</span>
            </li>
          )}

          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              userId={userId}
              participantName={name}
            />
          ))}
        </ol>

        {!loading && !loadError && !canSend && (
          <p className="conversation-permission">
            You must be friends to send messages.
          </p>
        )}
      </div>

      {(canSend || draft.length > 0) && (
        <form
          onSubmit={onSubmit}
          className="conversation-compose"
        >
          <label className="sr-only" htmlFor="message-body">
            Message
          </label>

          <div className="conversation-input-shell">
            <textarea
              id="message-body"
              value={draft}
              placeholder={messagePlaceholder}
              onChange={(event) => {
                onDraftChange(event.target.value)
              }}
              onKeyDown={submitOnEnter}
              rows={1}
              maxLength={1000}
              disabled={sending || !canSend}
            />

            <button
              type="submit"
              className="conversation-send"
              disabled={sending || !canSend}
              aria-label={sendButtonLabel}
            >
              <span aria-hidden="true">➤</span>
            </button>
          </div>

          {sendError && (
            <p role="alert" className="form-error">
              {sendError}
            </p>
          )}
        </form>
      )}
    </section>
  )
}
