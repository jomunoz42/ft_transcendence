import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'

import { getErrorMessage } from '../lib/api.ts'
import { durationLabel } from '../lib/format.ts'
import { searchSpotifySongs, type SpotifySong } from '../lib/top10Api.ts'

type Props = {
  adding: boolean
  onSelect: (song: SpotifySong) => Promise<void>
}

function SongCover({ song }: { song: SpotifySong }) {
  if (song.cover_url) return <img src={song.cover_url} alt="" />

  return <span className="top10-search-cover" aria-hidden="true">♫</span>
}

function songDetails(song: SpotifySong) {
  if (song.album) return `${song.artist} · ${song.album}`

  return song.artist
}

function actionLabel(adding: boolean) {
  if (adding) return 'Adding…'

  return 'Add'
}

function searchLabel(searching: boolean) {
  if (searching) return 'Searching…'

  return 'Search'
}

export default function Top10SongPicker({ adding, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SpotifySong[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState('')
  const searchRequest = useRef<AbortController | null>(null)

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
      if (!request.signal.aborted) {
        setError(getErrorMessage(reason, 'Could not search Spotify.'))
      }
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
            <button
              className="button button-outline"
              type="button"
              disabled={adding}
              aria-label={`Add ${song.title} by ${song.artist} to your Top 10`}
              onClick={() => void onSelect(song)}
            >
              {actionLabel(adding)}
            </button>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="top10-picker" aria-busy={searching || adding}>
      <p className="top10-picker-hint">
        Search Spotify and choose one song to add to the first available rank.
      </p>
      <form className="top10-search-form" onSubmit={search}>
        <label htmlFor="top10-song-search">Song or artist</label>
        <div>
          <input
            id="top10-song-search"
            type="search"
            maxLength={200}
            value={query}
            disabled={searching || adding}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button className="button button-dark" disabled={searching || adding}>
            {searchLabel(searching)}
          </button>
        </div>
      </form>
      {error && <p className="form-error" role="alert">{error}</p>}
      {resultList()}
    </div>
  )
}
