import { useEffect } from 'react'

import { SESSION_EXPIRED_EVENT } from '../lib/api.ts'
import type { PresenceStatus } from '../websocket/useWebSocket.ts'

export default function useSessionExpiry(
  presenceStatus: PresenceStatus,
  onSessionExpired: () => void,
) {
  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED_EVENT, onSessionExpired)

    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, onSessionExpired)
    }
  }, [onSessionExpired])

  useEffect(() => {
    if (presenceStatus === 'login-required') {
      onSessionExpired()
    }
  }, [onSessionExpired, presenceStatus])
}
