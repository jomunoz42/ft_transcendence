import { useEffect, useState, type FormEvent } from 'react'

import SearchResultRow from '../components/SearchResultRow.tsx'
import { ApiError, getErrorMessage } from '../lib/api.ts'
import {
  initialSearch,
  searchSongs,
  type SongSearch,
  type SongSearchResponse,
} from '../lib/searchApi.ts'
import {
  emptyResultMessage,
  pageLabel,
  resultCountLabel,
} from '../lib/searchResults.ts'

type Props = {
  onSessionExpired: () => void
}

const emptyFilters = { q: '', artist: '', album: '' }

export default function SearchPage({ onSessionExpired }: Props) {
  const [draft, setDraft] = useState(emptyFilters)
  const [search, setSearch] = useState<SongSearch | null>(null)
  const [formError, setFormError] = useState('')
  const [result, setResult] = useState<{
    search: SongSearch
    data?: SongSearchResponse
    error?: string
  } | null>(null)

  useEffect(() => {
    if (search === null) return

    const controller = new AbortController()

    void searchSongs(search, controller.signal).then((data) => {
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

  let currentResult = null

  if (search !== null && result?.search === search) currentResult = result

  const data = currentResult?.data
  const error = currentResult?.error
  const loading = search !== null && currentResult === null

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

  function retrySearch() {
    setSearch((current) => {
      if (current) return { ...current }

      return current
    })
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
          <button className="button button-outline" type="button" onClick={retrySearch}>Retry</button>
        </div>}
        {data && <>
          <p role="status" aria-live="polite" aria-atomic="true">
            <span>{data.total} {resultCountLabel(data.total)} found</span>
            {data.total > 0 && <>
              {' · '}
              <span>{pageLabel(data)}</span>
            </>}
          </p>
          {data.items.length === 0 && <p>{emptyResultMessage(data)}</p>}
          {data.items.length > 0 && (
            <ul className="search-results" aria-label="Search results">
              {data.items.map((song) => <SearchResultRow key={song.id} song={song} />)}
            </ul>
          )}
        </>}
      </div>
      {search && <nav className="search-pagination" aria-label="Search pagination">
        <button className="button button-outline" type="button"
          disabled={loading || Boolean(error) || search.page <= 1}
          onClick={() => setSearch({ ...search, page: search.page - 1 })}>Previous</button>
        <button className="button button-outline" type="button"
          disabled={!data || search.page >= data.total_pages || search.page >= 10_000}
          onClick={() => setSearch({ ...search, page: search.page + 1 })}>Next</button>
      </nav>}
      {data && search?.page === 10_000 && data.total_pages > 10_000 && (
        <p>Refine your filters to see more results.</p>
      )}
    </section>
  )
}
