import { useEffect, useRef, useState } from 'react'

import HomeTop10Section from '../components/HomeTop10Section.tsx'
import ProfileCard from '../components/ProfileCard.tsx'
import ProfileComments from '../components/ProfileComments.tsx'
import ProfileReactions from '../components/ProfileReactions.tsx'
import type { SongDraft } from '../components/Top10.tsx'
import { api, getErrorMessage, type ProfileData, type User } from '../lib/api.ts'
import {
  compareTop10ByRank,
  top10SongArtist,
  top10SongTitle,
} from '../lib/format.ts'
import { loadProfile } from '../lib/profileApi.ts'
import {
  addTop10Entry,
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

function createDraft(profile: ProfileData | null): SongDraft[] {
  const orderedEntries = [...(profile?.top10_entries ?? [])]
  orderedEntries.sort(compareTop10ByRank)

  return orderedEntries.map((entry) => ({
    entryId: entry.id,
    songId: entry.song_id,
    title: top10SongTitle(entry),
    artist: top10SongArtist(entry),
  }))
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
  const [removingSong, setRemovingSong] = useState(false)
  const [addingSong, setAddingSong] = useState(false)
  const [top10Message, setTop10Message] = useState('')
  const [friendCount, setFriendCount] = useState<number | null>(null)
  const removeRequest = useRef<AbortController | null>(null)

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

    void loadProfile(controller.signal).then((loadedProfile) => {
      if (!controller.signal.aborted) {
        setProfile(loadedProfile)
        setError('')
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(getErrorMessage(reason, 'Could not load your Top 10.'))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })

    return () => controller.abort()
  }, [user, notificationRevision])

  async function refreshProfile() {
    setProfile(await loadProfile())
  }

  useEffect(() => () => removeRequest.current?.abort(), [])

  function toggleTop10Editor() {
    if (editingTop10) {
      setEditingTop10(false)
      return
    }

    setDraft(createDraft(profile))
    setTop10Message('')
    setPickerOpen(false)
    setEditingTop10(true)
  }

  function openPicker() {
    setEditingTop10(false)
    setTop10Message('')
    setPickerOpen(true)
  }

  function closePicker() {
    setTop10Message('')
    setPickerOpen(false)
  }

  async function addSong(song: SpotifySong) {
    const rank = firstAvailableRank(profile?.top10_entries)

    if (rank === null) {
      setTop10Message('Your Top 10 already has ten songs.')
      return
    }

    setAddingSong(true)
    setTop10Message('')

    try {
      await addTop10Entry(user.id, song, rank)
      const refreshedProfile = await loadProfile()

      setProfile(refreshedProfile)
      setPickerOpen(false)
      setTop10Message(`${song.title} was added to your Top 10.`)
    } catch (reason) {
      setTop10Message(getErrorMessage(reason, 'Could not add this song.'))
    } finally {
      setAddingSong(false)
    }
  }

  async function removeSong(index: number) {
    const song = draft[index]

    if (!song || removingSong) return

    const controller = new AbortController()
    removeRequest.current = controller
    setRemovingSong(true)
    setTop10Message('')

    try {
      await removeTop10Entry(user.id, song.entryId, controller.signal)
      const refreshedProfile = await loadProfile(controller.signal)

      if (!controller.signal.aborted) {
        setProfile(refreshedProfile)
        setDraft(createDraft(refreshedProfile))
        setTop10Message('Song removed from your Top 10.')
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setTop10Message(getErrorMessage(reason, 'Could not remove this song.'))
      }
    } finally {
      if (!controller.signal.aborted) {
        removeRequest.current = null
        setRemovingSong(false)
      }
    }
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
        removing={removingSong}
        adding={addingSong}
        message={top10Message}
        onToggleEditor={toggleTop10Editor}
        onOpenPicker={openPicker}
        onClosePicker={closePicker}
        onSelectSong={addSong}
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
