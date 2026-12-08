import {
  useState,
  type FormEvent,
} from 'react'

import SectionHeading from './SectionHeading.tsx'
import {
  api,
  getErrorMessage,
  type ProfileComment,
  type User,
} from '../lib/api.ts'

type ProfileCommentsProps = {
  user: User
  userId: number
  comments?: ProfileComment[]
  canViewTop10: boolean
  onReload: () => Promise<void>
}

export default function ProfileComments({
  user,
  userId,
  comments,
  canViewTop10,
  onReload,
}: ProfileCommentsProps) {
  const [commentBody, setCommentBody] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editBody, setEditBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState('')

  async function sendComment(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()

    const body = commentBody.trim()

    if (!body) {
      return
    }

    if (!canViewTop10) {
      return
    }

    setBusy(true)
    setActionMessage('')
    let posted = false

    try {
      await api(`/api/v1/profiles/${userId}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body,
        }),
      })

      posted = true
      setCommentBody('')
      await onReload()
    } catch (reason) {
      let message = getErrorMessage(reason, 'Could not post your comment.')
      if (posted) {
        message = 'Comment posted, but the page could not refresh. Reload to see the latest comments.'
      }

      setActionMessage(message)
    } finally {
      setBusy(false)
    }
  }

  async function saveComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = editBody.trim()

    if (!body || editingId === null || !canViewTop10) {
      return
    }

    setBusy(true)
    setActionMessage('')
    let updated = false

    try {
      await api(`/api/v1/profiles/${userId}/comments/${editingId}`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      })
      updated = true
      setEditingId(null)
      setEditBody('')
      await onReload()
    } catch (reason) {
      let message = getErrorMessage(reason, 'Could not update your comment.')
      if (updated) {
        message = 'Comment updated, but the page could not refresh. Reload to see the latest comments.'
      }
      setActionMessage(message)
    } finally {
      setBusy(false)
    }
  }

  async function deleteComment(commentId: number) {
    setBusy(true)
    setActionMessage('')
    let deleted = false

    try {
      await api(
        `/api/v1/profiles/${userId}/comments/${commentId}`,
        {
          method: 'DELETE',
        },
      )

      deleted = true
      await onReload()
    } catch (reason) {
      let message = getErrorMessage(reason, 'Could not delete your comment.')
      if (deleted) {
        message = 'Comment deleted, but the page could not refresh. Reload to see the latest comments.'
      }

      setActionMessage(message)
    } finally {
      setBusy(false)
    }
  }

  function renderControls(comment: ProfileComment) {
    const isAuthor = comment.author_id === user.id

    if (!isAuthor && userId !== user.id) {
      return null
    }

    return (
      <div className="comment-actions">
        {isAuthor && editingId !== comment.id && (
          <button
            className="text-button"
            type="button"
            disabled={busy}
            aria-label={`Edit comment ${comment.id}`}
            onClick={() => {
              setEditingId(comment.id)
              setEditBody(comment.body)
              setActionMessage('')
            }}
          >
            Edit
          </button>
        )}
        <button
          className="text-button"
          type="button"
          disabled={busy}
          aria-label={`Delete comment ${comment.id}`}
          onClick={() => {
            void deleteComment(comment.id)
          }}
        >
          Delete
        </button>
      </div>
    )
  }

  function renderComments() {
    if (!comments || comments.length === 0) {
      return (
        <p className="social-state">
          No comments yet.
        </p>
      )
    }

    function renderCommentBody(comment: ProfileComment) {
      if (editingId !== comment.id) return <p>{comment.body}</p>

      return (
        <form className="comment-form comment-edit-form" onSubmit={saveComment}>
          <label htmlFor={`comment-edit-${comment.id}`}>Edit your comment</label>
          <textarea
            id={`comment-edit-${comment.id}`}
            value={editBody}
            rows={3}
            maxLength={2000}
            onChange={(event) => setEditBody(event.target.value)}
          />
          <div className="comment-actions">
            <button className="button button-dark" type="submit" disabled={busy || !editBody.trim()}>
              Save comment
            </button>
            <button
              className="text-button"
              type="button"
              disabled={busy}
              onClick={() => setEditingId(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )
    }

    return comments.map((comment) => (
      <article className="comment-item" key={comment.id}>
        {renderCommentBody(comment)}

        <small>
          {comment.author_name ?? `Listener #${comment.author_id}`}
        </small>

        {renderControls(comment)}
      </article>
    ))
  }

  function renderActionMessage() {
    if (!actionMessage) {
      return null
    }

    return (
      <p
        className="social-state"
        role="alert"
      >
        {actionMessage}
      </p>
    )
  }

  function renderConversation() {
    if (!canViewTop10) {
      return (
        <p className="social-state">
          Comments are unavailable for this Top 10.
        </p>
      )
    }

    const commentIsEmpty = !commentBody.trim()
    const postButtonDisabled = busy || commentIsEmpty

    return (
      <>
        <form
          className="comment-form"
          onSubmit={sendComment}
        >
          <textarea
            aria-label="Write a comment"
            value={commentBody}
            rows={3}
            maxLength={2000}
            placeholder="Say something about their list…"
            onChange={(event) => {
              setCommentBody(event.target.value)
            }}
          />

          <button
            className="button button-dark"
            type="submit"
            disabled={postButtonDisabled}
          >
            Post comment
          </button>
        </form>

        <div className="comments-list">
          {renderComments()}
        </div>
      </>
    )
  }

  return (
    <section className="card social-card">
      <SectionHeading
        eyebrow="CONVERSATION"
        title="Comments"
      />

      {renderConversation()}
      {renderActionMessage()}
    </section>
  )
}
