import { useCallback, useEffect, useRef, useState } from 'react'

import Shell from '../components/Shell.tsx'
import LegalFooter from '../components/LegalFooter.tsx'
import useSessionExpiry from '../hooks/useSessionExpiry.ts'
import { ApiError, api, type User } from '../lib/api.ts'
import { loadUserAvatar } from '../lib/currentUser.ts'
import AuthPage from '../pages/AuthPage.tsx'
import PrivacyPage from '../pages/PrivacyPage.tsx'
import TermsPage from '../pages/TermsPage.tsx'
import { useWebSocket } from '../websocket/useWebSocket.ts'
import AuthenticatedPage from './AuthenticatedPage.tsx'
import { currentPath, type Route } from './routes.tsx'

type Theme = 'light' | 'dark'
type SessionStatus = { authenticated: boolean }

function getInitialTheme(): Theme {
  try {
    if (window.localStorage.getItem('myplaylist-theme') === 'dark') {
      return 'dark'
    }
  } catch {
    // Browser storage may be unavailable in some profiles.
  }
  return 'light'
}

export default function App() {
  const [path, setPath] = useState<Route>(currentPath)
  const [user, setUser] = useState<User | null>(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [loggingOut, setLoggingOut] = useState(false)
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const [headerNotice, setHeaderNotice] = useState('')
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const presence = useWebSocket(user !== null && !loggingOut, user?.id)

  const handleSessionExpired = useCallback(() => {
    setUser(null)
    window.history.replaceState({}, '', '/login')
    setPath('/login')
  }, [])

  useSessionExpiry(presence.status, handleSessionExpired)

  function handleAuthenticated(authenticatedUser: User) {
    setUser(authenticatedUser)
    void loadUserAvatar(authenticatedUser).then((userWithAvatar) => {
      setUser((currentUser) => {
        if (currentUser === null) {
          return null
        }

        if (currentUser.id !== userWithAvatar.id) {
          return currentUser
        }

        return userWithAvatar
      })
    })

    window.history.replaceState({}, '', '/')
    setPath('/')
  }

  function handleDisplayNameChange(displayName: string) {
    setUser((currentUser) => {
      if (currentUser === null) {
        return null
      }

      return {
        ...currentUser,
        display_name: displayName,
      }
    })
  }

  function handleAvatarChange(avatarUrl: string) {
    setUser((currentUser) => {
      if (currentUser === null) {
        return null
      }

      return {
        ...currentUser,
        avatar_url: avatarUrl,
      }
    })
  }

  function handleAccountDeleted() {
    if (user !== null) {
      try {
        window.localStorage.removeItem(`myplaylist-blocked-users-${user.id}`)
      } catch {
        // Account deletion and navigation must still finish without browser storage.
      }
    }
    setHeaderNotice('')
    setUser(null)
    window.history.replaceState({}, '', '/login')
    setPath('/login')
  }

  function handleToggleTheme() {
    setTheme((currentTheme) => {
      if (currentTheme === 'light') {
        return 'dark'
      }

      return 'light'
    })
  }

  function showHeaderWarning(message: string) {
    setHeaderNotice(message)

    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current)
    }

    noticeTimerRef.current = setTimeout(() => {
      setHeaderNotice('')
      noticeTimerRef.current = null
    }, 5000)
  }

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current)
      }
    }
  }, [])

  async function handleLogout() {
    setLoggingOut(true)
    try {
      await api<void>('/api/v1/auth/logout', {
        method: 'POST',
      })
      setUser(null)
      window.history.replaceState({}, '', '/login')
      setPath('/login')
    } finally {
      setLoggingOut(false)
    }
  }

  useEffect(() => {
    function handlePopState() {
      setPath(currentPath())
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem('myplaylist-theme', theme)
    } catch {
      // The selected theme still applies for this session.
    }
  }, [theme])

  useEffect(() => {
    if (checkingSession) {
      return
    }

    if (user !== null) {
      return
    }

    if (path === '/login') {
      return
    }

    if (path === '/register' || path === '/privacy' || path === '/terms') {
      return
    }

    window.history.replaceState({}, '', '/login')
  }, [checkingSession, path, user])

  useEffect(() => {
    let cancelled = false

    api<SessionStatus>('/api/v1/auth/session', { cache: 'no-store' })
      .then(({ authenticated }) => {
        if (cancelled) {
          return
        }

        if (!authenticated) {
          return
        }

        return api<User>('/api/v1/auth/me', { cache: 'no-store' })
      })
      .then(async (currentUser) => {
        if (cancelled || currentUser === undefined) {
          return
        }

        const userWithAvatar = await loadUserAvatar(currentUser)

        if (cancelled) {
          return
        }

        setUser(userWithAvatar)

        const route = currentPath()
        const isAuthPage = route === '/login' || route === '/register'

        if (isAuthPage) {
          window.history.replaceState({}, '', '/')
          setPath('/')
        }
      })
      .catch((error) => {
        if (cancelled) {
          return
        }

        if (error instanceof ApiError && error.status === 401) {
          return
        }

        console.error('Could not restore session', error)
      })
      .finally(() => {
        if (cancelled) {
          return
        }

        setCheckingSession(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (checkingSession) {
    return (
      <main className="page-content">
        Loading session…
      </main>
    )
  }

  if (path === '/privacy' || path === '/terms') {
    let legalPage = <TermsPage />

    if (path === '/privacy') {
      legalPage = <PrivacyPage />
    }

    return (
      <div className="legal-public-layout">
        <main id="main-content">
          {legalPage}
        </main>
        <LegalFooter />
      </div>
    )
  }

  if (user === null || path === '/login' || path === '/register') {
    return (
      <div className="auth-with-legal-footer">
        <AuthPage
          register={path === '/register'}
          onAuthenticated={handleAuthenticated}
        />
        <LegalFooter />
      </div>
    )
  }

  let page = (
    <AuthenticatedPage
      path={path}
      user={user}
      presence={presence}
      notificationRevision={presence.notificationRevision}
      messagesRevision={presence.messagesRevision}
      onWarning={showHeaderWarning}
      onDisplayNameChange={handleDisplayNameChange}
      onAvatarChange={handleAvatarChange}
      onAccountDeleted={handleAccountDeleted}
      onSessionExpired={handleSessionExpired}
    />
  )

  if (loggingOut) {
    page = <p role="status">Signing out…</p>
  }

  return (
    <Shell
      path={path}
      theme={theme}
      user={user}
      headerNotice={headerNotice}
      onToggleTheme={handleToggleTheme}
      onLogout={handleLogout}
      notificationRevision={presence.notificationRevision}
      connectionStatus={presence.status}
      onSessionExpired={handleSessionExpired}
      loggingOut={loggingOut}
    >
      {page}
    </Shell>
  )
}
