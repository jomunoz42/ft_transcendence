import { useEffect, useRef, useState } from 'react'

import {
  ApiError,
  getErrorMessage,
  type User,
} from '../lib/api.ts'
import {
  getActionSuccessMessage,
  withProfile,
  withoutProfile,
  type DirectoryProfile,
  type RelationshipAction,
  type RelationshipState,
} from '../lib/friends.ts'
import {
  fetchFriendsPageData,
  performRelationshipAction,
  type RelationshipData,
} from '../lib/friendsApi.ts'

export default function useFriendsPage(
  user: User,
  onWarning: (message: string) => void,
  notificationRevision: number,
) {
  const [friends, setFriends] = useState<DirectoryProfile[]>([])
  const [incomingRequests, setIncomingRequests] = useState<DirectoryProfile[]>([])
  const [outgoingRequests, setOutgoingRequests] = useState<DirectoryProfile[]>([])
  const [blockedUsers, setBlockedUsers] = useState<DirectoryProfile[]>([])
  const [profiles, setProfiles] = useState<DirectoryProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [workingUserId, setWorkingUserId] = useState<number | null>(null)
  const [addFriendOpen, setAddFriendOpen] = useState(false)

  const relationshipLoadId = useRef(0)
  const initialRevision = useRef(notificationRevision)
  function applyRelationshipData(
    relationships: RelationshipData,
  ) {
    setFriends(relationships.friends)
    setIncomingRequests(relationships.incoming)
    setOutgoingRequests(relationships.outgoing)
    setBlockedUsers(relationships.blocked)
  }

  useEffect(() => {
    let cancelled = false

    async function loadPage() {
      const loadId = ++relationshipLoadId.current
      try {
        const pageData = await fetchFriendsPageData(user.id)

        if (cancelled) {
          return
        }

        if (loadId !== relationshipLoadId.current) {
          return
        }

        applyRelationshipData(pageData)
        setProfiles(pageData.profiles)
        setError('')
      } catch (reason) {
        if (cancelled || loadId !== relationshipLoadId.current) {
          return
        }

        const message = getErrorMessage(
          reason,
          'Could not load people.',
        )

        setError(message)
      } finally {
        if (!cancelled && loadId === relationshipLoadId.current) {
          setLoading(false)
        }
      }
    }

    void loadPage()

    return () => {
      cancelled = true
      relationshipLoadId.current += 1
    }
  }, [user.id])

  async function refreshRelationships(currentUserId: number) {
    const loadId = ++relationshipLoadId.current
    const pageData = await fetchFriendsPageData(currentUserId).catch((reason: unknown) => {
      if (loadId === relationshipLoadId.current) throw reason
      return null
    })
    if (!pageData || loadId !== relationshipLoadId.current) return
    applyRelationshipData(pageData)
    setProfiles(pageData.profiles)
    setError('')
    setLoading(false)
  }

  useEffect(() => {
    if (notificationRevision === initialRevision.current) return
    void refreshRelationships(user.id).catch(() => {
      setActionError('Could not refresh relationships.')
    })
  }, [notificationRevision, user.id])

  useEffect(() => {
    function refreshOnFocus() {
      if (document.visibilityState === 'hidden') return
      void refreshRelationships(user.id).catch(() => {
        setActionError('Could not refresh relationships.')
      })
    }

    window.addEventListener('focus', refreshOnFocus)
    document.addEventListener('visibilitychange', refreshOnFocus)
    return () => {
      window.removeEventListener('focus', refreshOnFocus)
      document.removeEventListener('visibilitychange', refreshOnFocus)
    }
  }, [user.id])

  function clearActionMessages() {
    setActionError('')
    setActionMessage('')
  }

  function applySuccessfulAction(
    userId: number,
    action: RelationshipAction,
    status: string,
  ) {
    const candidates = [
      ...profiles,
      ...friends,
      ...incomingRequests,
      ...outgoingRequests,
      ...blockedUsers,
    ]
    const profile = candidates.find((item) => item.user_id === userId)

    if (!profile) return

    setFriends((current) => withoutProfile(current, userId))
    setIncomingRequests((current) => withoutProfile(current, userId))
    setOutgoingRequests((current) => withoutProfile(current, userId))
    setBlockedUsers((current) => withoutProfile(current, userId))

    if (action === 'request' && status !== 'accepted') {
      setOutgoingRequests((current) => withProfile(current, profile))
      return
    }

    if (action === 'request' || action === 'accept') {
      setFriends((current) => withProfile(current, profile))
      return
    }

    if (action === 'block') {
      const blockedProfile = { ...profile, avatar_url: null }
      setBlockedUsers((current) => withProfile(current, blockedProfile))
    }
  }

  function toggleAddFriendPanel() {
    setAddFriendOpen((currentValue) => {
      return !currentValue
    })

    clearActionMessages()
  }

  function closeAddFriendPanel() {
    setAddFriendOpen(false)
  }

  function changeQuery(nextQuery: string) {
    setQuery(nextQuery)
    clearActionMessages()
  }

  async function handleRelationshipAction(
    userId: number,
    action: RelationshipAction,
  ) {
    setWorkingUserId(userId)
    clearActionMessages()

    let result: Awaited<ReturnType<typeof performRelationshipAction>>

    try {
      result = await performRelationshipAction(
        userId,
        action,
      )
    } catch (reason) {
      if (
        action === 'request' &&
        reason instanceof ApiError &&
        reason.status === 404
      ) {
        onWarning(
          'Could not send the request. This person may have blocked you or may no longer be available.',
        )
        setWorkingUserId(null)
        return
      }

      const message = getErrorMessage(
        reason,
        'Could not update this relationship.',
      )

      setActionError(message)
      setWorkingUserId(null)
      return
    }

    const message = getActionSuccessMessage(
      action,
      result.status,
    )

    setActionMessage(message)
    applySuccessfulAction(userId, action, result.status)

    if (action === 'request' || action === 'accept') {
      setQuery('')
    }

    try {
      await refreshRelationships(user.id)
    } catch {
      setActionError(
        'Relationship updated, but the latest state could not be refreshed.',
      )
    } finally {
      setWorkingUserId(null)
    }
  }

  function getRelationship(
    userId: number,
  ): RelationshipState {
    if (blockedUsers.some((profile) => profile.user_id === userId)) {
      return 'blocked'
    }

    const isFriend = friends.some((profile) => {
      return profile.user_id === userId
    })

    if (isFriend) {
      return 'friend'
    }

    const requestWasReceived = incomingRequests.some((profile) => {
      return profile.user_id === userId
    })

    if (requestWasReceived) {
      return 'received'
    }

    const requestWasSent = outgoingRequests.some((profile) => {
      return profile.user_id === userId
    })

    if (requestWasSent) {
      return 'sent'
    }

    return 'none'
  }

  const normalizedQuery = query
    .trim()
    .toLocaleLowerCase()

  const matchingProfiles = profiles.filter((profile) => {
    const displayName = profile.display_name.toLocaleLowerCase()

    return displayName.includes(normalizedQuery)
  })

  return {
    friends,
    incomingRequests,
    outgoingRequests,
    blockedUsers,
    matchingProfiles,
    loading,
    error,
    query,
    actionError,
    actionMessage,
    workingUserId,
    addFriendOpen,
    getRelationship,
    changeQuery,
    toggleAddFriendPanel,
    closeAddFriendPanel,
    handleRelationshipAction,
  }
}
