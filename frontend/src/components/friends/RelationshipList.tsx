import SectionHeading from '../SectionHeading.tsx'
import type { DirectoryProfile, RelationshipAction, RelationshipState } from '../../lib/friends.ts'
import { RequestRow } from './FriendRow.tsx'

type Props = {
  title: string
  emptyMessage: string
  profiles: DirectoryProfile[]
  relationship: RelationshipState
  loading: boolean
  error: string
  workingUserId: number | null
  onAction: (userId: number, action: RelationshipAction) => void
}

export default function RelationshipList({
  title, emptyMessage, profiles, relationship, loading, error, workingUserId, onAction,
}: Props) {
  return (
    <section className="card friends-card">
      <SectionHeading title={`${title} (${profiles.length})`} />
      {loading ? <p className="social-state">Loading…</p> : error ? (
        <p className="social-state" role="alert">{error}</p>
      ) : profiles.length === 0 ? (
        <p className="social-state">{emptyMessage}</p>
      ) : (
        <div className="friend-list">
          {profiles.map((profile) => (
            <RequestRow
              key={profile.user_id}
              profile={profile}
              relationship={relationship}
              working={workingUserId === profile.user_id}
              onAction={onAction}
            />
          ))}
        </div>
      )}
    </section>
  )
}
