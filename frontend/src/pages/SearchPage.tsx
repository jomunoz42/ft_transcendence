import { useEffect, useRef, useState, type FormEvent } from 'react'

import CatalogSearchForm, {
  type SearchDraft,
} from '../components/CatalogSearchForm.tsx'
import CatalogSearchResults from '../components/CatalogSearchResults.tsx'
import {
  ApiError,
  getErrorMessage,
  type Top10Entry,
  type User,
} from '../lib/api.ts'
import {
  initialSearch,
  searchSongs,
  type CatalogSong,
  type SongSearch,
  type SongSearchResponse,
} from '../lib/searchApi.ts'
import {
  addCatalogTop10Entry,
  firstAvailableRank,
  loadTop10Entries,
  removeTop10Entry,
} from '../lib/top10Api.ts'

type Props = {
  user: User
  onSessionExpired: () => void
}

type SearchResult = {
  search: SongSearch
  data?: SongSearchResponse
  error?: string
}

const emptyDraft: SearchDraft = {
  q: '',
  artist: '',
  album: '',
  provider: '',
}

function filterDescription(search: SongSearch) {
  const filters: string[] = []

  if (search.q) filters.push(`Text: ${search.q}`)
  if (search.artist) filters.push(`Artist: ${search.artist}`)
  if (search.album) filters.push(`Album: ${search.album}`)
  if (search.provider) filters.push(`Provider: ${search.provider}`)
  if (filters.length === 0) return 'None'

  return filters.join(' · ')
}

function findCatalogEntry(entries: Top10Entry[], song: CatalogSong) {
  return entries.find((entry) => entry.song_id === song.id)
}

function isSessionExpired(reason: unknown, onSessionExpired: () => void) {
  if (reason instanceof ApiError && reason.status === 401) {
    onSessionExpired()
    return true
  }

  return false
}

export default function SearchPage({ user, onSessionExpired }: Props) {
  const [draft, setDraft] = useState<SearchDraft>(emptyDraft)
  const [search, setSearch] = useState<SongSearch>(initialSearch)
  const [result, setResult] = useState<SearchResult | null>(null)
  const [entries, setEntries] = useState<Top10Entry[] | null>(null)
  const [top10Error, setTop10Error] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [mutatingSongId, setMutatingSongId] = useState<number | null>(null)
  const actionRequest = useRef<AbortController | null>(null)

  useEffect(() => {
    const request = new AbortController()

    void searchSongs(search, request.signal).then((data) => {
      if (!request.signal.aborted) setResult({ search, data })
    }).catch((reason: unknown) => {
      if (request.signal.aborted || isSessionExpired(reason, onSessionExpired)) return

      setResult({
        search,
        error: getErrorMessage(reason, 'Could not search songs.'),
      })
    })

    return () => request.abort()
  }, [search, onSessionExpired])

  useEffect(() => {
    const request = new AbortController()

    void loadTop10Entries(user.id, request.signal).then((loadedEntries) => {
      if (!request.signal.aborted) setEntries(loadedEntries)
    }).catch((reason: unknown) => {
      if (request.signal.aborted || isSessionExpired(reason, onSessionExpired)) return

      setTop10Error(getErrorMessage(reason, 'Could not load your Top 10.'))
    })

    return () => request.abort()
  }, [onSessionExpired, user.id])

  useEffect(() => () => actionRequest.current?.abort(), [])

  async function refreshTop10(request: AbortController) {
    try {
      const loadedEntries = await loadTop10Entries(user.id, request.signal)

      if (!request.signal.aborted) setEntries(loadedEntries)
    } catch (reason) {
      if (request.signal.aborted || isSessionExpired(reason, onSessionExpired)) return

      setActionError(getErrorMessage(
        reason,
        'The Top 10 changed, but its latest state could not be refreshed.',
      ))
    }
  }

  function reportActionError(reason: unknown, request: AbortController, fallback: string) {
    if (request.signal.aborted || isSessionExpired(reason, onSessionExpired)) return

    setActionError(getErrorMessage(reason, fallback))
  }

  async function addSong(song: CatalogSong) {
    const rank = firstAvailableRank(entries ?? [])

    if (entries === null || rank === null || mutatingSongId !== null) return

    const request = new AbortController()

    actionRequest.current = request
    setMutatingSongId(song.id)
    setActionMessage('')
    setActionError('')

    try {
      const created = await addCatalogTop10Entry(
        user.id,
        song.id,
        rank,
        request.signal,
      )

      if (!request.signal.aborted) {
        setEntries((current) => [...(current ?? []), created])
        setActionMessage(`${song.title} was added to your Top 10.`)
      }
      await refreshTop10(request)
    } catch (reason) {
      reportActionError(reason, request, 'Could not add this song.')
    } finally {
      if (!request.signal.aborted) {
        actionRequest.current = null
        setMutatingSongId(null)
      }
    }
  }

  async function removeSong(song: CatalogSong, entry: Top10Entry) {
    if (mutatingSongId !== null) return

    const request = new AbortController()

    actionRequest.current = request
    setMutatingSongId(song.id)
    setActionMessage('')
    setActionError('')

    try {
      await removeTop10Entry(user.id, entry.id, request.signal)

      if (!request.signal.aborted) {
        setEntries((current) => {
          if (!current) return current

          return current.filter((item) => item.id !== entry.id)
        })
        setActionMessage(`${song.title} was removed from your Top 10.`)
      }
      await refreshTop10(request)
    } catch (reason) {
      reportActionError(reason, request, 'Could not remove this song.')
    } finally {
      if (!request.signal.aborted) {
        actionRequest.current = null
        setMutatingSongId(null)
      }
    }
  }

  function songAction(song: CatalogSong) {
    if (entries === null || top10Error) return null

    const entry = findCatalogEntry(entries, song)
    const disabled = mutatingSongId !== null

    if (entry) {
      let label = 'Remove from Top 10'

      if (mutatingSongId === song.id) label = 'Removing…'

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

    if (mutatingSongId === song.id) label = 'Adding…'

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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSearch((current) => ({
      ...current,
      page: 1,
      q: draft.q.trim(),
      artist: draft.artist.trim(),
      album: draft.album.trim(),
      provider: draft.provider.trim(),
    }))
  }

  function reset() {
    setDraft(emptyDraft)
    setSearch({ ...initialSearch })
  }

  function changeDraft(field: keyof SearchDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
  }

  function changeSearch(changes: Partial<SongSearch>) {
    setSearch((current) => ({ ...current, ...changes }))
  }

  let currentResult: SearchResult | null = null

  if (result?.search === search) currentResult = result

  return (
    <section className="card search-page" aria-labelledby="song-search-title">
      <h2 id="song-search-title">Search songs</h2>
      <p className="search-description">Explore songs saved in the MyPlaylist catalog.</p>
      <CatalogSearchForm
        draft={draft}
        search={search}
        onDraftChange={changeDraft}
        onSearchChange={changeSearch}
        onSubmit={submit}
        onReset={reset}
      />
      <CatalogSearchResults
        data={currentResult?.data}
        error={currentResult?.error}
        loading={currentResult === null}
        search={search}
        appliedFilters={filterDescription(search)}
        renderAction={songAction}
        onRetry={() => setSearch({ ...search })}
        onPageChange={(page) => changeSearch({ page })}
      />
      {top10Error && <p className="social-state" role="alert">{top10Error}</p>}
      {actionMessage && <p className="social-state" role="status">{actionMessage}</p>}
      {actionError && <p className="social-state" role="alert">{actionError}</p>}
    </section>
  )
}
