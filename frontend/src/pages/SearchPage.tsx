import { useEffect, useRef, useState } from 'react'

import SpotifySongSearch from '../components/SpotifySongSearch.tsx'
import {
  ApiError,
  getErrorMessage,
  type ProfileData,
  type Top10Entry,
  type User,
} from '../lib/api.ts'
import { loadProfile } from '../lib/profileApi.ts'
import {
  addTop10Entry,
  firstAvailableRank,
  removeTop10Entry,
  type SpotifySong,
} from '../lib/top10Api.ts'

type Props = {
  user: User
  onSessionExpired: () => void
}

function findEntry(
  entries: Top10Entry[],
  song: SpotifySong,
) {
  return entries.find((entry) => {
    return entry.song?.provider_id === song.provider_id
  })
}

export default function SearchPage({ user, onSessionExpired }: Props) {
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [loadingProfile, setLoadingProfile] = useState(true)
  const [mutatingSong, setMutatingSong] = useState('')
  const [message, setMessage] = useState('')
  const actionRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const request = new AbortController()

    void loadProfile(user.id, request.signal).then((loadedProfile) => {
      if (!request.signal.aborted) setProfile(loadedProfile)
    }).catch((reason: unknown) => {
      if (request.signal.aborted) return

      if (reason instanceof ApiError && reason.status === 401) {
        onSessionExpired()
        return
      }

      setMessage(getErrorMessage(reason, 'Could not load your Top 10.'))
    }).finally(() => {
      if (!request.signal.aborted) setLoadingProfile(false)
    })

    return () => request.abort()
  }, [onSessionExpired, user.id])

  useEffect(() => () => actionRequest.current?.abort(), [])

  function reportActionError(
    reason: unknown,
    request: AbortController,
    fallback: string,
  ) {
    if (request.signal.aborted) return

    if (reason instanceof ApiError && reason.status === 401) {
      onSessionExpired()
      return
    }

    setMessage(getErrorMessage(reason, fallback))
  }

  async function addSong(song: SpotifySong) {
    const rank = firstAvailableRank(profile?.top10_entries)

    if (rank === null || mutatingSong) return

    const request = new AbortController()

    actionRequest.current = request
    setMutatingSong(song.provider_id)
    setMessage('')

    try {
      await addTop10Entry(user.id, song, rank, request.signal)
      const refreshedProfile = await loadProfile(user.id, request.signal)

      if (!request.signal.aborted) {
        setProfile(refreshedProfile)
        setMessage(`${song.title} was added to your Top 10.`)
      }
    } catch (reason) {
      reportActionError(reason, request, 'Could not add this song.')
    } finally {
      if (!request.signal.aborted) {
        actionRequest.current = null
        setMutatingSong('')
      }
    }
  }

  async function removeSong(song: SpotifySong, entry: Top10Entry) {
    if (mutatingSong) return

    const request = new AbortController()

    actionRequest.current = request
    setMutatingSong(song.provider_id)
    setMessage('')

    try {
      await removeTop10Entry(user.id, entry.id, request.signal)
      const refreshedProfile = await loadProfile(user.id, request.signal)

      if (!request.signal.aborted) {
        setProfile(refreshedProfile)
        setMessage(`${song.title} was removed from your Top 10.`)
      }
    } catch (reason) {
      reportActionError(reason, request, 'Could not remove this song.')
    } finally {
      if (!request.signal.aborted) {
        actionRequest.current = null
        setMutatingSong('')
      }
    }
  }

  function songAction(song: SpotifySong) {
    if (loadingProfile || !profile) return null

    const entries = profile.top10_entries ?? []
    const entry = findEntry(entries, song)
    const disabled = Boolean(mutatingSong)

    if (entry) {
      let label = 'Remove from Top 10'

      if (mutatingSong === song.provider_id) label = 'Removing…'

      return (
        <button
          className="button button-outline"
          type="button"
          disabled={disabled}
          onClick={() => void removeSong(song, entry)}
        >
          {label}
        </button>
      )
    }

    if (entries.length >= 10) return null

    let label = 'Add to Top 10'

    if (mutatingSong === song.provider_id) label = 'Adding…'

    return (
      <button
        className="button button-outline"
        type="button"
        disabled={disabled}
        onClick={() => void addSong(song)}
      >
        {label}
      </button>
    )
  }

  return (
    <section className="card search-page" aria-labelledby="song-search-title">
      <h2 id="song-search-title">Search songs</h2>
      <SpotifySongSearch
        busy={Boolean(mutatingSong)}
        hint="Search Spotify and manage your Top 10."
        renderAction={songAction}
        onSessionExpired={onSessionExpired}
      />
      {message && <p className="social-state" role="status">{message}</p>}
    </section>
  )
}
