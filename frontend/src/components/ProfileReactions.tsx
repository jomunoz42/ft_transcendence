import { useState } from 'react'

import SectionHeading from './SectionHeading.tsx'
import {
  api,
  getErrorMessage,
  type ProfileReaction,
  type User,
} from '../lib/api.ts'

type ProfileReactionsProps = {
  user: User
  userId: number
  reactions?: ProfileReaction[]
  onReload: () => Promise<void>
}

export default function ProfileReactions({
  user,
  userId,
  reactions,
  onReload,
}: ProfileReactionsProps) {
  const [busy, setBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState('')

  if (!reactions) {
    return null
  }

  const currentReaction = reactions.find((item) => item.author_id === user.id)?.reaction
  const likes = reactions.filter((item) => item.reaction === 'like').length
  const dislikes = reactions.filter((item) => item.reaction === 'dislike').length

  async function changeReaction(reaction: 'like' | 'dislike' | null) {
    setBusy(true)
    setActionMessage('')
    let changed = false

    try {
      let request: RequestInit = { method: 'DELETE' }
      if (reaction !== null) {
        request = { method: 'POST', body: JSON.stringify({ reaction }) }
      }
      await api(`/api/v1/profiles/${userId}/reactions`, request)
      changed = true
      await onReload()
    } catch (reason) {
      let message = getErrorMessage(reason, 'Could not update your reaction.')
      if (changed) {
        message = 'Reaction changed, but the page could not refresh. Reload to see the latest totals.'
      }
      setActionMessage(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card social-card reaction-card" aria-busy={busy}>
      <SectionHeading eyebrow="YOUR TAKE" title="Reactions" />
      <div className="reaction-actions">
        {(['like', 'dislike'] as const).map((reaction) => {
          let label = 'Dislike'
          let count = dislikes
          if (reaction === 'like') {
            label = 'Like'
            count = likes
          }

          return (
            <button
              key={reaction}
              className="button button-outline reaction-button"
              type="button"
              aria-pressed={currentReaction === reaction}
              disabled={busy || user.id === userId}
              onClick={() => void changeReaction(reaction)}
            >
              {label} · {count}
            </button>
          )
        })}
        {currentReaction && (
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => void changeReaction(null)}
          >
            Remove reaction
          </button>
        )}
      </div>
      {actionMessage && <p className="social-state" role="alert">{actionMessage}</p>}
    </section>
  )
}
