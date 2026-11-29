import {
  useEffect,
  useState,
  type FormEvent,
} from 'react'

import ProfileCard from '../components/ProfileCard.tsx'
import ProfileComments from '../components/ProfileComments.tsx'
import ProfileReactions from '../components/ProfileReactions.tsx'
import SectionHeading from '../components/SectionHeading.tsx'
import SongRows from '../components/SongRows.tsx'
import Top10Editor, {
  type SongDraft,
} from '../components/Top10.tsx'
import {
  api,
  getErrorMessage,
  type ProfileData,
  type User,
} from '../lib/api.ts'
import { compareTop10ByRank } from '../lib/format.ts'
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
  const [top10Message, setTop10Message] = useState('')
  const [friendCount, setFriendCount] = useState<number | null>(null)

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
      return songIndex === index ? { ...song, title } : song
    }))
  }

  function changeSongArtist(index: number, artist: string) {
    setDraft((currentDraft) => currentDraft.map((song, songIndex) => {
      return songIndex === index ? { ...song, artist } : song
    }))
  }

  function addSong() {
    setDraft((currentDraft) => [
      ...currentDraft,
      { title: '', artist: '' },
    ])
  }

  function removeSong(index: number) {
    setDraft((currentDraft) => {
      return currentDraft.filter((_, songIndex) => songIndex !== index)
    })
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

  function renderTop10Message() {
    if (!top10Message) {
      return null
    }

    return (
      <p className="social-state" role="status">
        {top10Message}
      </p>
    )
  }

  function renderTop10Content() {
    if (editingTop10) {
      return (
        <Top10Editor
          draft={draft}
          saving={savingTop10}
          message={top10Message}
          onSubmit={saveTop10}
          onTitleChange={changeSongTitle}
          onArtistChange={changeSongArtist}
          onMoveSong={moveSong}
          onRemoveSong={removeSong}
          onAddSong={addSong}
        />
      )
    }

    if (loading) {
      return <p className="social-state">Loading your Top 10…</p>
    }

    if (error) {
      return <p className="social-state" role="alert">{error}</p>
    }

    const entries = profile?.top10_entries

    if (entries && entries.length > 0) {
      return <SongRows entries={entries} />
    }

    return (
      <div className="empty-top10">
        <p className="social-state">
          Your Top 10 is empty. Add the songs you love.
        </p>
        <button
          className="button button-outline"
          type="button"
          onClick={openTop10Editor}
        >
          Add your first song
        </button>
      </div>
    )
  }

  function renderTop10Actions() {
    if (editingTop10) {
      return null
    }

    return (
      <>
        <button
          className="add-song"
          type="button"
          onClick={openTop10Editor}
        >
          ＋ <span>Add a song to your list</span>
        </button>
        {renderTop10Message()}
      </>
    )
  }

  const editorButton = (
    <button
      className="button button-outline"
      type="button"
      onClick={toggleTop10Editor}
    >
      {editingTop10 ? 'Cancel' : 'Edit list'}
    </button>
  )

  return (
    <div className="home-grid">
      <section className="card top10-card">
        <SectionHeading
          title="Your Top 10"
          action={editorButton}
        />

        {renderTop10Content()}
        {renderTop10Actions()}
      </section>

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
