import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'

import { ApiError, getErrorMessage } from '../lib/api.ts'
import { durationLabel } from '../lib/format.ts'
import { searchSpotifySongs, type SpotifySong } from '../lib/top10Api.ts'

type Props = {
  busy?: boolean
  hint: string
  renderAction?: (song: SpotifySong) => ReactNode
  onSessionExpired?: () => void
}

function SongCover({ song }: { song: SpotifySong }) {
  if (song.cover_url) return <img src={song.cover_url} alt="" />

  return <span className="top10-search-cover" aria-hidden="true">♫</span>
}

function songDetails(song: SpotifySong) {
  if (song.album) return `${song.artist} · ${song.album}`

  return song.artist
}

function searchLabel(searching: boolean) {
  if (searching) return 'Searching…'

  return 'Search'
}

export default function SpotifySongSearch({
  busy = false,
  hint,
  renderAction,
  onSessionExpired,
}: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SpotifySong[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const searchRequest = useRef<AbortController | null>(null)
  const searchDisabled = searching || busy

  useEffect(() => () => searchRequest.current?.abort(), [])

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const searchQuery = query.trim()

    if (!searchQuery) {
      setError('Enter a song or artist to search Spotify.')
      return
    }

    searchRequest.current?.abort()
    const request = new AbortController()

    searchRequest.current = request
    setSearching(true)
    setResults(null)
    setError('')

    try {
      const songs = await searchSpotifySongs(searchQuery, request.signal)

      if (!request.signal.aborted) setResults(songs)
    } catch (reason) {
      if (request.signal.aborted) return

      if (reason instanceof ApiError && reason.status === 401 && onSessionExpired) {
        onSessionExpired()
        return
      }

      setError(getErrorMessage(reason, 'Could not search Spotify.'))
    } finally {
      if (!request.signal.aborted) {
        setSearching(false)
        searchRequest.current = null
      }
    }
  }

  function resultList() {
    if (searching) return <p className="social-state" role="status">Searching Spotify…</p>
    if (results === null) return null
    if (results.length === 0) return <p className="social-state">No songs found.</p>

    return (
      <ul className="top10-search-results" aria-label="Spotify search results">
        {results.map((song) => (
          <li key={song.provider_id} className="top10-search-result">
            <SongCover song={song} />
            <span className="top10-search-song">
              <strong>{song.title}</strong>
              <small>{songDetails(song)}</small>
            </span>
            <span className="duration">{durationLabel(song.duration_ms)}</span>
            {renderAction && renderAction(song)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="top10-picker" aria-busy={searchDisabled}>
      <p className="top10-picker-hint">{hint}</p>
      <form className="top10-search-form" onSubmit={search}>
        <label htmlFor="spotify-song-search">Song or artist</label>
        <div>
          <input
            id="spotify-song-search"
            type="search"
            maxLength={200}
            value={query}
            disabled={searchDisabled}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button className="button button-dark" disabled={searchDisabled}>
            {searchLabel(searching)}
          </button>
        </div>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {resultList()}
    </div>
  )
}
