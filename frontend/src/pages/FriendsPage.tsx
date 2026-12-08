import FriendsListSection from '../components/friends/FriendList.tsx'
import FriendRequestsSection from '../components/friends/FriendRequest.tsx'
import RelationshipList from '../components/friends/RelationshipList.tsx'
import useFriendsPage from '../hooks/useFriendsPage.ts'
import type { User } from '../lib/api.ts'
import type { Presence } from '../lib/friends.ts'

type FriendsPageProps = {
  user: User
  presence: Presence
  notificationRevision: number
  onWarning: (message: string) => void
}

export default function FriendsPage({
  user,
  presence,
  notificationRevision,
  onWarning,
}: FriendsPageProps) {
  const friendsPage = useFriendsPage(user, onWarning, notificationRevision)

  function renderActionMessage() {
    if (!friendsPage.actionError && !friendsPage.actionMessage) {
      return null
    }

    return (
      <>
        {friendsPage.actionError && (
          <p
            className="form-error"
            role="alert"
          >
            {friendsPage.actionError}
          </p>
        )}
        {friendsPage.actionMessage && (
          <p
            className="form-note"
            role="status"
          >
            {friendsPage.actionMessage}
          </p>
        )}
      </>
    )
  }

  return (
    <div className="friends-page-content">
      {renderActionMessage()}

      <FriendsListSection
        friends={friendsPage.friends}
        presence={presence}
        loading={friendsPage.loading}
        error={friendsPage.error}
        workingUserId={friendsPage.workingUserId}
        onAction={friendsPage.handleRelationshipAction}
      />

      <FriendRequestsSection
        requests={friendsPage.incomingRequests}
        matchingProfiles={friendsPage.matchingProfiles}
        loading={friendsPage.loading}
        error={friendsPage.error}
        query={friendsPage.query}
        addFriendOpen={friendsPage.addFriendOpen}
        workingUserId={friendsPage.workingUserId}
        getRelationship={friendsPage.getRelationship}
        onQueryChange={friendsPage.changeQuery}
        onTogglePanel={friendsPage.toggleAddFriendPanel}
        onClosePanel={friendsPage.closeAddFriendPanel}
        onAction={friendsPage.handleRelationshipAction}
      />

      <RelationshipList
        title="Outgoing requests"
        emptyMessage="No outgoing requests."
        profiles={friendsPage.outgoingRequests}
        relationship="sent"
        loading={friendsPage.loading}
        error={friendsPage.error}
        workingUserId={friendsPage.workingUserId}
        onAction={friendsPage.handleRelationshipAction}
      />

      <RelationshipList
        title="Blocked users"
        emptyMessage="No blocked users."
        profiles={friendsPage.blockedUsers}
        relationship="blocked"
        loading={friendsPage.loading}
        error={friendsPage.error}
        workingUserId={friendsPage.workingUserId}
        onAction={friendsPage.handleRelationshipAction}
      />
    </div>
  )
}
