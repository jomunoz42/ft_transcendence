import type { User } from '../lib/api.ts'
import type { Presence } from '../lib/friends.ts'
import ConversationPage from '../pages/ConversationPage.tsx'
import FriendsPage from '../pages/FriendsPage.tsx'
import HomePage from '../pages/HomePage.tsx'
import MemberProfilePage from '../pages/ProfilePage.tsx'
import SearchPage from '../pages/SearchPage.tsx'
import SettingsPage from '../pages/SettingsPage.tsx'
import type { Route } from './routes.tsx'

type AuthenticatedPageProps = {
  path: Route
  user: User
  presence: Presence
  notificationRevision: number
  messagesRevision: number
  onWarning: (message: string) => void
  onDisplayNameChange: (displayName: string) => void
  onAvatarChange: (avatarUrl: string) => void
  onAccountDeleted: () => void
  onSessionExpired: () => void
}

export default function AuthenticatedPage({
  path,
  user,
  presence,
  notificationRevision,
  messagesRevision,
  onWarning,
  onDisplayNameChange,
  onAvatarChange,
  onAccountDeleted,
  onSessionExpired,
}: AuthenticatedPageProps) {
  if (path === '/friends') {
    return (
      <FriendsPage
        user={user}
        presence={presence}
        notificationRevision={notificationRevision}
        onWarning={onWarning}
      />
    )
  }

  if (path === '/search') {
    return <SearchPage user={user} onSessionExpired={onSessionExpired} />
  }

  if (path === '/settings') {
    return (
      <SettingsPage
        user={user}
        onDisplayNameChange={onDisplayNameChange}
        onAvatarChange={onAvatarChange}
        onAccountDeleted={onAccountDeleted}
      />
    )
  }

  if (path.startsWith('/members/')) {
    const memberId = Number(path.split('/').at(-1))

    return <MemberProfilePage user={user} userId={memberId} />
  }

  if (path.startsWith('/messages/')) {
    const peerId = Number(path.split('/').at(-1))

    return (
      <ConversationPage
        key={`${user.id}-${peerId}`}
        user={user}
        peerId={peerId}
        messagesRevision={messagesRevision}
        onSessionExpired={onSessionExpired}
      />
    )
  }

  return (
    <HomePage
      user={user}
      presenceStatus={presence.status}
      notificationRevision={notificationRevision}
    />
  )
}
