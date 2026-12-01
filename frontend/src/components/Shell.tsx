import type { ReactNode } from 'react'

import {
  links,
  type Route,
} from '../app/routes.tsx'
import moonIcon from '../assets/icons/moonIcon.svg'
import sunIcon from '../assets/icons/sunIcon.svg'
import type { User } from '../lib/api.ts'
import Sidebar from './Sidebar.tsx'
import LegalFooter from './LegalFooter.tsx'
import NotificationBell from './NotificationBell.tsx'
import type { PresenceStatus } from '../websocket/useWebSocket.ts'

type Theme = 'light' | 'dark'

type ShellProps = {
  path: Route
  children: ReactNode
  theme: Theme
  user: User
  headerNotice: string
  onToggleTheme: () => void
  onLogout: () => Promise<void>
  notificationRevision: number
  connectionStatus: PresenceStatus
  onSessionExpired: () => void
}

function getPageTitle(path: Route) {
  const currentLink = links.find((item) => item.to === path)

  if (currentLink) {
    return currentLink.label
  }

  if (path.startsWith('/members/')) {
    return 'Listener profile'
  }

  return 'MyPlaylist'
}

export default function Shell({
  path,
  children,
  theme,
  user,
  headerNotice,
  onToggleTheme,
  onLogout,
  notificationRevision,
  connectionStatus,
  onSessionExpired,
}: ShellProps) {
  const pageTitle = getPageTitle(path)
  const darkModeEnabled = theme === 'dark'

  let themeTitle = 'Dark mode off'
  let themeIcon = moonIcon

  if (darkModeEnabled) {
    themeTitle = 'Dark mode on'
    themeIcon = sunIcon
  }

  let activeConversationId: number | undefined
  if (path.startsWith('/messages/')) {
    activeConversationId = Number(path.split('/').at(-1))
  }

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
      >
        Skip to content
      </a>

      <Sidebar
        path={path}
        user={user}
        onLogout={onLogout}
      />

      <div className="main-column">
        <header className="topbar">
          <div>
            <h1>{pageTitle}</h1>
          </div>

          <div className="topbar-actions">
            {headerNotice && (
              <div
                className="header-notice"
                role="alert"
                aria-live="assertive"
              >
                {headerNotice}
              </div>
            )}
            <button
              className="theme-switch"
              type="button"
              role="switch"
              aria-checked={darkModeEnabled}
              onClick={onToggleTheme}
              aria-label="Dark mode"
              title={themeTitle}
            >
              <span className="theme-switch-thumb">
                <img
                  src={themeIcon}
                  alt=""
                  aria-hidden="true"
                />
              </span>
            </button>
            <NotificationBell key={user.id} revision={notificationRevision}
              activeConversationId={activeConversationId}
              connectionStatus={connectionStatus} onSessionExpired={onSessionExpired} />
          </div>
        </header>

        <main
          id="main-content"
          className="page-content"
          tabIndex={-1}
        >
          {children}
        </main>
        <LegalFooter />
      </div>
    </div>
  )
}
