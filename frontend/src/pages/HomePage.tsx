import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'

import HomeTop10Section from '../components/HomeTop10Section.tsx'
import ProfileCard from '../components/ProfileCard.tsx'
import ProfileComments from '../components/ProfileComments.tsx'
import ProfileReactions from '../components/ProfileReactions.tsx'
import type { SongDraft } from '../components/Top10.tsx'
import {
  api,
  getErrorMessage,
  type ProfileData,
  type User,
} from '../lib/api.ts'
import { compareTop10ByRank } from '../lib/format.ts'
import { addManualSongToTop10, removeTop10Entry } from '../lib/top10Api.ts'
import type { PresenceStatus } from '../websocket/useWebSocket.ts'
import type { ApiFriend } from '../lib/friends.ts'

type HomePageProps = {
  user: User
  presenceStatus: PresenceStatus
  notificationRevision?: number
}

function createDraft(profile: ProfileData | null) {
  const entries = profile?.top10_entries

  if (!entries) {
    return []
  }

  const orderedEntries = [...entries]
  orderedEntries.sort(compareTop10ByRank)

  return orderedEntries.map((entry) => ({
    entryId: entry.id,
    title: entry.song?.title ?? '',
    artist: entry.song?.artist ?? '',
  }))
}

function loadProfile(signal?: AbortSignal) {
  return api<ProfileData>('/api/v1/profiles/me', { signal })
}

function validateDraft(draft: SongDraft[]) {
  const songKeys = new Set<string>()

  for (const song of draft) {
    const title = song.title.trim()
    const artist = song.artist.trim()

    if (!title || !artist) {
      return 'Every song needs a title and artist.'
    }

    const songKey = `${title.toLocaleLowerCase()}\u0000${artist.toLocaleLowerCase()}`

    if (songKeys.has(songKey)) {
      return 'The same song cannot appear more than once.'
    }

    songKeys.add(songKey)
  }

  return ''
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
  const [draft, setDraft] = useState<SongDraft[]>([])
  const [savingTop10, setSavingTop10] = useState(false)
  const [removingSong, setRemovingSong] = useState(false)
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
    let cancelled = false
    const request = new AbortController()

    void loadProfile(request.signal)
      .then((loadedProfile) => {
        if (!cancelled) {
          setProfile(loadedProfile)
          setError('')
        }
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(getErrorMessage(reason, 'Could not load your Top 10.'))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
      request.abort()
    }
  }, [user, notificationRevision])

  async function refreshProfile() {
    setProfile(await loadProfile())
  }

  useEffect(() => () => removeRequest.current?.abort(), [])

  function openTop10Editor() {
    setDraft(createDraft(profile))
    setTop10Message('')
    setEditingTop10(true)
  }

  function toggleTop10Editor() {
    if (editingTop10) {
      setEditingTop10(false)
      return
    }

    openTop10Editor()
  }

  function changeSongTitle(index: number, title: string) {
    setDraft((currentDraft) => currentDraft.map((song, songIndex) => {
      if (songIndex === index) return { ...song, title }

      return song
    }))
  }

  function changeSongArtist(index: number, artist: string) {
    setDraft((currentDraft) => currentDraft.map((song, songIndex) => {
      if (songIndex === index) return { ...song, artist }

      return song
    }))
  }

  function addSong() {
    setDraft((currentDraft) => [
      ...currentDraft,
      { title: '', artist: '' },
    ])
  }

  async function removeSong(index: number) {
    const song = draft[index]

    if (!song || removingSong) return

    if (song.entryId === undefined) {
      setDraft((currentDraft) => currentDraft.filter((_, songIndex) => songIndex !== index))
      return
    }

    const entryId = song.entryId
    const controller = new AbortController()
    removeRequest.current = controller
    setRemovingSong(true)
    setTop10Message('')

    try {
      await removeTop10Entry(user.id, entryId, controller.signal)

      if (!controller.signal.aborted) {
        setDraft((currentDraft) => currentDraft.filter((item) => item.entryId !== entryId))
        setProfile((current) => {
          if (!current) return current

          return {
            ...current,
            top10_entries: current.top10_entries?.filter((entry) => entry.id !== entryId),
          }
        })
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

  function moveSong(index: number, direction: -1 | 1) {
    const targetIndex = index + direction

    if (targetIndex < 0 || targetIndex >= draft.length) {
      return
    }

    setDraft((currentDraft) => {
      const reorderedDraft = [...currentDraft]
      const currentSong = reorderedDraft[index]

      reorderedDraft[index] = reorderedDraft[targetIndex]
      reorderedDraft[targetIndex] = currentSong

      return reorderedDraft
    })
  }

  async function saveTop10(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const validationMessage = validateDraft(draft)

    if (validationMessage) {
      setTop10Message(validationMessage)
      return
    }

    setSavingTop10(true)
    setTop10Message('')

    try {
      const newSongs = draft.filter((song) => song.entryId === undefined)

      if (newSongs.length > 0) {
        const usedRanks = new Set(profile?.top10_entries?.map((entry) => entry.rank) ?? [])
        const availableRanks = Array.from({ length: 10 }, (_, index) => index + 1)
          .filter((rank) => !usedRanks.has(rank))

        if (newSongs.length > availableRanks.length) {
          setTop10Message('Your Top 10 does not have enough free positions.')
          return
        }

        for (const [index, song] of newSongs.entries()) {
          await addManualSongToTop10(
            user.id,
            song.title.trim(),
            song.artist.trim(),
            availableRanks[index],
          )
        }
      } else {
        const top10 = draft.map((song, index) => ({
          provider: 'manual',
          provider_id: `manual-${globalThis.crypto.randomUUID()}`,
          title: song.title.trim(),
          artist: song.artist.trim(),
          rank: index + 1,
        }))

        await api('/api/v1/profiles/me', {
          method: 'POST',
          body: JSON.stringify({ top10 }),
        })
      }

      const refreshedProfile = await api<ProfileData>(
        '/api/v1/profiles/me',
      )

      setProfile(refreshedProfile)
      setEditingTop10(false)
      setTop10Message('Top 10 saved.')
    } catch (reason) {
      setTop10Message(getErrorMessage(reason, 'Could not save your Top 10.'))
    } finally {
      setSavingTop10(false)
    }
  }

  return (
    <div className="home-grid">
      <HomeTop10Section
        profile={profile}
        loading={loading}
        error={error}
        editing={editingTop10}
        draft={draft}
        saving={savingTop10}
        removing={removingSong}
        message={top10Message}
        onToggleEditor={toggleTop10Editor}
        onOpenEditor={openTop10Editor}
        onSubmit={saveTop10}
        onTitleChange={changeSongTitle}
        onArtistChange={changeSongArtist}
        onMoveSong={moveSong}
        onRemoveSong={removeSong}
        onAddSong={addSong}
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
