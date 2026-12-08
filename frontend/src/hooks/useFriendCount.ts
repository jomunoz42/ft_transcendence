import { useEffect, useState } from 'react'

import { api } from '../lib/api.ts'
import type { ApiFriend } from '../lib/friends.ts'

export default function useFriendCount(userId: number, revision: number) {
  const [friendCount, setFriendCount] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    const request = new AbortController()

    async function refreshCount() {
      try {
        const friends = await api<ApiFriend[]>('/api/v1/friends', {
          signal: request.signal,
        })
        if (active) setFriendCount(friends.length)
      } catch {
        if (active) setFriendCount(null)
      }
    }

    function refreshOnFocus() {
      if (document.visibilityState !== 'hidden') void refreshCount()
    }

    void refreshCount()
    window.addEventListener('focus', refreshOnFocus)

    return () => {
      active = false
      request.abort()
      window.removeEventListener('focus', refreshOnFocus)
    }
  }, [revision, userId])

  return friendCount
}
