import { api } from './api.ts'
import {
  convertFriends,
  getActionRequest,
  type ApiFriend,
  type DirectoryProfile,
  type FriendRequests,
  type RelationshipAction,
} from './friends.ts'

export type RelationshipData = {
  friends: DirectoryProfile[]
  incoming: DirectoryProfile[]
  outgoing: DirectoryProfile[]
  blocked: DirectoryProfile[]
}

export type FriendsPageData = RelationshipData & {
  profiles: DirectoryProfile[]
}

function addDirectoryDetails(
  relationships: RelationshipData,
  profiles: DirectoryProfile[],
) {
  const profilesById = new Map(
    profiles.map((profile) => [profile.user_id, profile]),
  )

  function addDetails(items: DirectoryProfile[]) {
    return items.map((item) => {
      const profile = profilesById.get(item.user_id)

      if (!profile) {
        return item
      }

      return {
        ...item,
        ...profile,
      }
    })
  }

  return {
    friends: addDetails(relationships.friends),
    incoming: addDetails(relationships.incoming),
    outgoing: addDetails(relationships.outgoing),
    blocked: addDetails(relationships.blocked),
  }
}

function hideBlockedAvatars(
  profiles: DirectoryProfile[],
  blockedUserIds: Set<number>,
) {
  return profiles.map((profile) => {
    if (!blockedUserIds.has(profile.user_id)) {
      return profile
    }

    return {
      ...profile,
      avatar_url: null,
    }
  })
}

export async function fetchRelationshipData(): Promise<RelationshipData> {
  const [friends, requests, blocks] = await Promise.all([
    api<ApiFriend[]>('/api/v1/friends'),
    api<FriendRequests>('/api/v1/friends/requests'),
    api<ApiFriend[]>('/api/v1/friends/blocks'),
  ])

  return {
    friends: convertFriends(friends),
    incoming: convertFriends(requests.incoming),
    outgoing: convertFriends(requests.outgoing),
    blocked: convertFriends(blocks),
  }
}

export async function fetchFriendsPageData(
  currentUserId: number,
): Promise<FriendsPageData> {
  const [relationships, profiles] = await Promise.all([
    fetchRelationshipData(),
    api<DirectoryProfile[]>('/api/v1/profiles'),
  ])

  const otherProfiles = profiles.filter((profile) => {
    return profile.user_id !== currentUserId
  })
  const blockedUserIds = new Set(
    relationships.blocked.map((profile) => profile.user_id),
  )
  const visibleProfiles = hideBlockedAvatars(
    otherProfiles,
    blockedUserIds,
  )
  const visibleRelationships = {
    ...relationships,
    blocked: hideBlockedAvatars(relationships.blocked, blockedUserIds),
  }
  const detailedRelationships = addDirectoryDetails(
    visibleRelationships,
    visibleProfiles,
  )

  return {
    ...detailedRelationships,
    profiles: visibleProfiles,
  }
}

export async function performRelationshipAction(
  userId: number,
  action: RelationshipAction,
) {
  const request = getActionRequest(action, userId)

  return api<{ status: string }>(
    request.path,
    {
      method: request.method,
    },
  )
}
