import type { ProfileData, User } from '../lib/api.ts'
import useFriendCount from '../hooks/useFriendCount.ts'
import type { PresenceStatus } from '../websocket/useWebSocket.ts'
import ProfileCard from './ProfileCard.tsx'
import ProfileComments from './ProfileComments.tsx'
import ProfileReactions from './ProfileReactions.tsx'

type Props = {
  user: User
  profile: ProfileData | null
  presenceStatus: PresenceStatus
  notificationRevision: number
  error: string
  onReload: () => Promise<void>
}

export default function HomeRightRail({
  user,
  profile,
  presenceStatus,
  notificationRevision,
  error,
  onReload,
}: Props) {
  const friendCount = useFriendCount(user.id, notificationRevision)

  return (
    <aside className="right-rail">
      <ProfileCard
        user={user}
        profile={profile}
        presenceStatus={presenceStatus}
        friendCount={friendCount}
      />
      {profile && !error && (
        <>
          <ProfileComments
            user={user}
            userId={user.id}
            comments={profile.comments}
            canViewTop10={Array.isArray(profile.comments)}
            onReload={onReload}
          />
          <ProfileReactions
            user={user}
            userId={user.id}
            reactions={profile.reactions}
            onReload={onReload}
          />
        </>
      )}
    </aside>
  )
}
