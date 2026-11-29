import { useEffect, useRef, useState, type FormEvent } from 'react'

import { ApiError, api, getErrorMessage, type ProfileData, type Top10Entry } from '../lib/api.ts'
import { durationLabel } from '../lib/format.ts'
import { initialSearch, searchSongs, type SongSearch, type SongSearchResponse } from '../lib/searchApi.ts'
import { addCatalogSongToTop10 } from '../lib/top10Api.ts'

type Props = {
  userId: number
  onSessionExpired: () => void
}
const emptyFilters = { q: '', artist: '', album: '' }

function includes(value: string | null, query: string) {
  return value?.toLocaleLowerCase().includes(query.toLocaleLowerCase()) ?? false
}

function matchesSearch(song: SongSearchResponse['items'][number], search: SongSearch) {
  const textMatches = !search.q || [song.title, song.artist, song.album]
    .some((value) => includes(value, search.q))
  const artistMatches = !search.artist || includes(song.artist, search.artist)
  const albumMatches = !search.album || includes(song.album, search.album)

  return textMatches && artistMatches && albumMatches
}

function firstAvailableRank(entries: Top10Entry[]) {
  const usedRanks = new Set(entries.map((entry) => entry.rank))

  for (let rank = 1; rank <= 10; rank += 1) {
    if (!usedRanks.has(rank)) return rank
  }

  return null
}

export default function SearchPage({ userId, onSessionExpired }: Props) {
  const [draft, setDraft] = useState(emptyFilters)
  const [search, setSearch] = useState<SongSearch | null>(null)
  const [formError, setFormError] = useState('')
  const [top10Entries, setTop10Entries] = useState<Top10Entry[] | null>(null)
  const [top10Error, setTop10Error] = useState('')
  const [addingSongId, setAddingSongId] = useState<number | null>(null)
  const addRequest = useRef<AbortController | null>(null)
  const [result, setResult] = useState<{
    search: SongSearch
    data?: SongSearchResponse
    error?: string
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    api<ProfileData>('/api/v1/profiles/me', { signal: controller.signal })
      .then((profile) => {
        if (!controller.signal.aborted) {
          setTop10Entries(profile.top10_entries ?? [])
          setTop10Error('')
        }
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        if (reason instanceof ApiError && reason.status === 401) {
          onSessionExpired()
          return
        }
        setTop10Error(getErrorMessage(reason, 'Could not check your Top 10.'))
      })

    return () => controller.abort()
  }, [userId, onSessionExpired])

  useEffect(() => () => addRequest.current?.abort(), [])

  useEffect(() => {
    if (search === null) return

    const controller = new AbortController()
    searchSongs(search, controller.signal).then((data) => {
      if (!controller.signal.aborted) setResult({ search, data })
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 401) {
        onSessionExpired()
        return
      }
      setResult({ search, error: getErrorMessage(reason, 'Could not search songs.') })
    })
    return () => controller.abort()
  }, [search, onSessionExpired])

  const currentResult = search !== null && result?.search === search ? result : null
  const data = currentResult?.data
  const error = currentResult?.error
  const loading = search !== null && currentResult === null
  const visibleItems = data && search
    ? data.items.filter((song) => matchesSearch(song, search))
    : []
  const appliedFilters = [
    search?.q && `Text: ${search.q}`,
    search?.artist && `Artist: ${search.artist}`,
    search?.album && `Album: ${search.album}`,
  ].filter(Boolean).join(' · ')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const filters = {
      q: draft.q.trim(),
      artist: draft.artist.trim(),
      album: draft.album.trim(),
    }

    if (!filters.q && !filters.artist && !filters.album) {
      setFormError('Enter a title, artist or album to search.')
      return
    }

    setFormError('')
    setSearch((current) => ({
      ...(current ?? initialSearch),
      ...filters,
      page: 1,
    }))
  }

  function reset() {
    setDraft(emptyFilters)
    setSearch(null)
    setResult(null)
    setFormError('')
  }

  async function addToTop10(song: SongSearchResponse['items'][number]) {
    if (top10Entries === null || addingSongId !== null) return

    const rank = firstAvailableRank(top10Entries)

    if (rank === null) return

    const controller = new AbortController()
    addRequest.current = controller
    setAddingSongId(song.id)
    setTop10Error('')

    try {
      const entry = await addCatalogSongToTop10(userId, song.id, rank, controller.signal)

      if (!controller.signal.aborted) {
        setTop10Entries((current) => current ? [...current, entry] : [entry])
      }
    } catch (reason) {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 401) {
        onSessionExpired()
      } else {
        setTop10Error(getErrorMessage(reason, 'Could not add this song to your Top 10.'))
      }
    } finally {
      if (!controller.signal.aborted) {
        addRequest.current = null
        setAddingSongId(null)
      }
    }
  }

  const top10Full = top10Entries !== null && firstAvailableRank(top10Entries) === null
  const isInTop10 = (songId: number) => {
    return top10Entries?.some((entry) => entry.song_id === songId) ?? false
  }

  return (
    <section className="card search-page" aria-labelledby="song-search-title">
      <h2 id="song-search-title">Search songs</h2>
      <p className="search-description">Explore songs saved in the MyPlaylist catalog.</p>
      <form onSubmit={submit} className="song-search-form" aria-label="Song search">
        <label className="search-query">
          Search title, artist or album
          <input type="search" maxLength={200} value={draft.q}
            onChange={(event) => setDraft({ ...draft, q: event.target.value })} />
        </label>
        <label>
          Artist
          <input maxLength={200} value={draft.artist}
            onChange={(event) => setDraft({ ...draft, artist: event.target.value })} />
        </label>
        <label>
          Album
          <input maxLength={200} value={draft.album}
            onChange={(event) => setDraft({ ...draft, album: event.target.value })} />
        </label>
        <div className="search-actions">
          <button className="button button-dark" type="submit">Search</button>
          <button className="button button-outline" type="button" onClick={reset}>Clear filters</button>
        </div>
      </form>
      {formError && <p className="form-error" role="alert">{formError}</p>}

      {search && <div className="search-controls">
        <label>
          Sort by
          <select value={search.sort} onChange={(event) => setSearch({ ...search,
            sort: event.target.value as SongSearch['sort'], page: 1 })}>
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="created_at">Date added</option>
          </select>
        </label>
        <label>
          Direction
          <select value={search.order} onChange={(event) => setSearch({ ...search,
            order: event.target.value as SongSearch['order'], page: 1 })}>
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        <label>
          Results per page
          <select value={search.page_size} onChange={(event) => setSearch({ ...search,
            page_size: Number(event.target.value), page: 1 })}>
            {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>}

      <div aria-busy={loading}>
        {!search && !formError && <p className="search-prompt">Enter a title, artist or album to search.</p>}
        {loading && <p role="status">Loading songs…</p>}
        {error && <div role="alert">
          <p>{error}</p>
          <button className="button button-outline" type="button" onClick={() => {
            setSearch((current) => current ? { ...current } : current)
          }}>Retry</button>
        </div>}
        {data && <>
          <p role="status" aria-live="polite" aria-atomic="true">
            <span>{data.total} {data.total === 1 ? 'song' : 'songs'} found</span>
            {data.total > 0 && <>
              {' · '}
              <span>{data.page <= data.total_pages
                ? `Page ${data.page} of ${data.total_pages}`
                : `Page ${data.page} is empty`}</span>
            </>}
          </p>
          <p className="search-applied-filters">
            <strong>Applied filters:</strong> {appliedFilters || 'None'}
          </p>
          {visibleItems.length === 0 ? <p>{data.items.length === 0 && data.total > 0
            ? 'This page is empty. Return to a previous page or search again.'
            : data.total === 0
            ? 'No songs match. Try changing your search or filters.'
            : 'No songs on this page match the applied search.'}</p> : (
            <ul className="search-results" aria-label="Search results">
              {visibleItems.map((song) => (
                <li key={song.id}>
                  <div className="search-song-info">
                    <strong>{song.title}</strong>
                    <span>{song.artist}</span>
                    <span>{song.album ?? 'Album unknown'}</span>
                  </div>
                  <div className="search-song-meta">
                    <span>{song.provider}</span>
                    <span>{durationLabel(song.duration_ms ?? undefined)}</span>
                    <span>Added <time dateTime={song.created_at}>{new Date(song.created_at).toLocaleDateString()}</time></span>
                  </div>
                  <button
                    className="button button-outline search-add-button"
                    type="button"
                    disabled={top10Entries === null || top10Full || addingSongId !== null || isInTop10(song.id)}
                    aria-label={`Add ${song.title} by ${song.artist} to Top 10`}
                    onClick={() => void addToTop10(song)}
                  >
                    {isInTop10(song.id)
                      ? 'In Top 10'
                      : top10Full
                        ? 'Top 10 full'
                        : addingSongId === song.id ? 'Adding…' : 'Add to Top 10'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>}
      </div>
      {top10Error && <p className="form-error" role="alert">{top10Error}</p>}
      {search && <nav className="search-pagination" aria-label="Search pagination">
        <button className="button button-outline" type="button" disabled={loading || !!error || search.page <= 1}
          onClick={() => setSearch({ ...search, page: search.page - 1 })}>Previous</button>
        <button className="button button-outline" type="button"
          disabled={!data || search.page >= data.total_pages || search.page >= 10_000}
          onClick={() => setSearch({ ...search, page: search.page + 1 })}>Next</button>
      </nav>}
      {data && search?.page === 10_000 && data.total_pages > 10_000 && <p>Refine your filters to see more results.</p>}
    </section>
  )
}
