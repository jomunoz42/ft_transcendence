import { useEffect, useRef, useState, type FormEvent } from 'react'

import HomeTop10Section from '../components/HomeTop10Section.tsx'
import ProfileCard from '../components/ProfileCard.tsx'
import ProfileComments from '../components/ProfileComments.tsx'
import ProfileReactions from '../components/ProfileReactions.tsx'
import { api, getErrorMessage, type ProfileData, type User } from '../lib/api.ts'
import {
  createTop10Draft,
  moveTop10Draft,
  saveTop10Draft,
  type SongDraft,
} from '../lib/top10Editor.ts'
import { loadProfile } from '../lib/profileApi.ts'
import {
  addSpotifyTop10Entry,
  findSpotifyTop10Entry,
  firstAvailableRank,
  removeTop10Entry,
  type SpotifySong,
} from '../lib/top10Api.ts'
import type { PresenceStatus } from '../websocket/useWebSocket.ts'
import type { ApiFriend } from '../lib/friends.ts'

type HomePageProps = {
  user: User
  presenceStatus: PresenceStatus
  notificationRevision?: number
}

export default function HomePage({
  user,
  presenceStatus,
  notificationRevision = 0,
}: HomePageProps) {
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingTop10, setEditingTop10] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [draft, setDraft] = useState<SongDraft[]>([])
  const [savingTop10, setSavingTop10] = useState(false)
  const [removingSong, setRemovingSong] = useState(false)
  const [addingSong, setAddingSong] = useState(false)
  const [top10Message, setTop10Message] = useState('')
  const [top10ActionError, setTop10ActionError] = useState('')
  const [friendCount, setFriendCount] = useState<number | null>(null)
  const removeRequest = useRef<AbortController | null>(null)
  const profileRequestId = useRef(0)
  const profileLoading = useRef(true)

  function beginProfileLoad() {
    const requestId = ++profileRequestId.current
    profileLoading.current = true
    setLoading(true)
    return requestId
  }

  function isCurrentProfileLoad(requestId: number) {
    return requestId === profileRequestId.current
  }

  function acceptProfile(requestId: number, loadedProfile: ProfileData) {
    if (!isCurrentProfileLoad(requestId)) return
    setProfile(loadedProfile)
    setDraft(createTop10Draft(loadedProfile))
    setError('')
  }

  function finishProfileLoad(requestId: number) {
    if (!isCurrentProfileLoad(requestId)) return
    profileLoading.current = false
    setLoading(false)
  }

  useEffect(() => {
    let active = true
    const requests = new AbortController()
    async function refreshCount() {
      try {
        const friends = await api<ApiFriend[]>('/api/v1/friends', { signal: requests.signal })
        if (active) setFriendCount(friends.length)
      } catch {
        if (active) setFriendCount(null)
      }
    }
    function onFocus() {
      if (document.visibilityState !== 'hidden') void refreshCount()
    }
    void refreshCount()
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      requests.abort()
      window.removeEventListener('focus', onFocus)
    }
  }, [user.id, notificationRevision])

  useEffect(() => {
    const controller = new AbortController()
    // oxlint-disable-next-line react/set-state-in-effect -- block stale editing during this request
    const requestId = beginProfileLoad()

    void loadProfile(user.id, controller.signal).then((loadedProfile) => {
      if (!controller.signal.aborted) {
        acceptProfile(requestId, loadedProfile)
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted && isCurrentProfileLoad(requestId)) {
        setError(getErrorMessage(reason, 'Could not load your Top 10.'))
      }
    }).finally(() => {
      if (!controller.signal.aborted) finishProfileLoad(requestId)
    })

    return () => controller.abort()
  }, [user, notificationRevision])

  async function refreshProfile() {
    const requestId = beginProfileLoad()
    try {
      acceptProfile(requestId, await loadProfile(user.id))
    } catch (reason) {
      if (isCurrentProfileLoad(requestId)) {
        setError(getErrorMessage(reason, 'Could not load your Top 10.'))
      }
      throw reason
    } finally {
      finishProfileLoad(requestId)
    }
  }

  useEffect(() => () => removeRequest.current?.abort(), [])

  function toggleTop10Editor() {
    if (profileLoading.current || error) return

    if (editingTop10) {
      setEditingTop10(false)
      return
    }

    if (loading || error || !Array.isArray(profile?.top10_entries)) return

    setDraft(createTop10Draft(profile))
    setTop10Message('')
    setTop10ActionError('')
    setPickerOpen(false)
    setEditingTop10(true)
  }

  function openPicker() {
    if (profileLoading.current || error || !Array.isArray(profile?.top10_entries)) return
    setEditingTop10(false)
    setTop10Message('')
    setTop10ActionError('')
    setPickerOpen(true)
  }

  function closePicker() {
    if (profileLoading.current) return
    setTop10Message('')
    setTop10ActionError('')
    setPickerOpen(false)
  }

  async function addSong(song: SpotifySong) {
    if (profileLoading.current || error || !Array.isArray(profile?.top10_entries)) return
    const rank = firstAvailableRank(profile?.top10_entries)

    if (rank === null) {
      setTop10Message('Your Top 10 already has ten songs.')
      return
    }

    setAddingSong(true)
    setTop10Message('')
    setTop10ActionError('')

    try {
      const created = await addSpotifyTop10Entry(user.id, song, rank)

      setProfile((currentProfile) => {
        if (!currentProfile) return currentProfile

        return {
          ...currentProfile,
          top10_entries: [
            ...(currentProfile.top10_entries ?? []),
            created,
          ],
        }
      })
      setPickerOpen(false)
      setTop10Message(`${song.title} was added to your Top 10.`)

      const requestId = beginProfileLoad()
      try {
        const refreshedProfile = await loadProfile(user.id)
        acceptProfile(requestId, refreshedProfile)
      } catch (reason) {
        if (isCurrentProfileLoad(requestId)) {
          setTop10ActionError(getErrorMessage(
            reason,
            'Could not refresh your Top 10 after adding the song.',
          ))
        }
      } finally {
        finishProfileLoad(requestId)
      }
    } catch (reason) {
      setTop10ActionError(getErrorMessage(reason, 'Could not add this song.'))
    } finally {
      setAddingSong(false)
    }
  }

  function spotifySongInTop10(song: SpotifySong) {
    const entries = profile?.top10_entries ?? []

    return Boolean(findSpotifyTop10Entry(entries, song))
  }

  async function removeSong(index: number) {
    const song = draft[index]

    if (!song || removingSong || profileLoading.current || error) return

    const controller = new AbortController()
    removeRequest.current = controller
    setRemovingSong(true)
    setTop10Message('')
    setTop10ActionError('')

    try {
      await removeTop10Entry(user.id, song.entryId, controller.signal)

      if (!controller.signal.aborted) {
        const remainingDraft = draft.filter((entry) => {
          return entry.entryId !== song.entryId
        })

        setDraft(remainingDraft)
        setProfile((currentProfile) => {
          if (!currentProfile) return currentProfile

          const entries = currentProfile.top10_entries ?? []

          return {
            ...currentProfile,
            top10_entries: entries.filter((entry) => {
              return entry.id !== song.entryId
            }),
          }
        })
        setTop10Message('Song removed from your Top 10.')
      }

      const requestId = beginProfileLoad()
      try {
        const refreshedProfile = await loadProfile(user.id, controller.signal)

        if (!controller.signal.aborted) {
          acceptProfile(requestId, refreshedProfile)
        }
      } catch (reason) {
        if (!controller.signal.aborted && isCurrentProfileLoad(requestId)) {
          setTop10ActionError(getErrorMessage(
            reason,
            'Could not refresh your Top 10 after removing the song.',
          ))
        }
      } finally {
        if (!controller.signal.aborted) finishProfileLoad(requestId)
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setTop10ActionError(getErrorMessage(reason, 'Could not remove this song.'))
      }
    } finally {
      if (!controller.signal.aborted) {
        removeRequest.current = null
        setRemovingSong(false)
      }
    }
  }

  function moveSong(index: number, direction: -1 | 1) {
    if (profileLoading.current || error) return
    setDraft((currentDraft) => {
      return moveTop10Draft(currentDraft, index, direction)
    })
  }

  async function saveTop10(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (profileLoading.current || error || !Array.isArray(profile?.top10_entries)) return
    setSavingTop10(true)
    const requestId = beginProfileLoad()
    setTop10Message('')

    const result = await saveTop10Draft(user.id, profile, draft)

    if (isCurrentProfileLoad(requestId)) {
      if (result.profile) acceptProfile(requestId, result.profile)
      if (result.error) {
        setTop10Message(result.error)
      } else {
        setEditingTop10(false)
        setTop10Message('Top 10 saved.')
      }
    }
    setSavingTop10(false)
    finishProfileLoad(requestId)
  }

  return (
    <div className="home-grid">
      <HomeTop10Section
        profile={profile}
        loading={loading}
        error={error}
        editing={editingTop10}
        pickerOpen={pickerOpen}
        draft={draft}
        saving={savingTop10}
        removing={removingSong}
        adding={addingSong}
        message={top10Message}
        actionError={top10ActionError}
        onToggleEditor={toggleTop10Editor}
        onOpenPicker={openPicker}
        onClosePicker={closePicker}
        onSelectSong={addSong}
        isSongSelected={spotifySongInTop10}
        onSubmit={saveTop10}
        onMoveSong={moveSong}
        onRemoveSong={removeSong}
      />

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
              onReload={refreshProfile}
            />
            <ProfileReactions
              user={user}
              userId={user.id}
              reactions={profile.reactions}
              onReload={refreshProfile}
            />
          </>
        )}
      </aside>
    </div>
  )
}
