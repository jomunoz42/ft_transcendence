import type { ReactNode } from 'react'

import type {
  CatalogSong,
  SongSearch,
  SongSearchResponse,
} from '../lib/searchApi.ts'
import SearchResultRow from './SearchResultRow.tsx'

type Props = {
  data?: SongSearchResponse
  error?: string
  loading: boolean
  search: SongSearch
  appliedFilters: string
  renderAction: (song: CatalogSong) => ReactNode
  onRetry: () => void
  onPageChange: (page: number) => void
}

function totalSummary(data: SongSearchResponse) {
  let noun = 'songs'

  if (data.total === 1) noun = 'song'

  return `${data.total} ${noun} found`
}

function pageSummary(data: SongSearchResponse) {
  if (data.total === 0) return ''

  let page = `Page ${data.page} of ${data.total_pages}`

  if (data.page > data.total_pages) page = `Page ${data.page} is empty`

  return page
}

function emptyMessage(data: SongSearchResponse) {
  if (data.total === 0) {
    return 'No songs match. Try changing your search or filters.'
  }

  return 'This page is empty. Return to a previous page or search again.'
}

export default function CatalogSearchResults({
  data,
  error,
  loading,
  search,
  appliedFilters,
  renderAction,
  onRetry,
  onPageChange,
}: Props) {
  function content() {
    if (loading) return <p role="status">Loading songs…</p>

    if (error) {
      return (
        <div role="alert">
          <p>{error}</p>
          <button className="button button-outline" type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      )
    }

    if (!data) return null

    return (
      <>
        <p role="status" aria-live="polite" aria-atomic="true">
          <span>{totalSummary(data)}</span>
          {pageSummary(data) && <>
            {' · '}
            <span>{pageSummary(data)}</span>
          </>}
        </p>
        <p className="search-applied-filters">
          <strong>Applied filters:</strong> {appliedFilters}
        </p>
        {data.items.length === 0 && <p>{emptyMessage(data)}</p>}
        {data.items.length > 0 && (
          <ul className="search-results" aria-label="Search results">
            {data.items.map((song) => (
              <SearchResultRow
                key={song.id}
                song={song}
                action={renderAction(song)}
              />
            ))}
          </ul>
        )}
      </>
    )
  }

  const previousDisabled = loading || Boolean(error) || search.page <= 1
  const nextDisabled = !data || search.page >= data.total_pages || search.page >= 10_000

  return (
    <>
      <div aria-busy={loading}>{content()}</div>
      <nav className="search-pagination" aria-label="Search pagination">
        <button
          className="button button-outline"
          type="button"
          disabled={previousDisabled}
          onClick={() => onPageChange(search.page - 1)}
        >
          Previous
        </button>
        <button
          className="button button-outline"
          type="button"
          disabled={nextDisabled}
          onClick={() => onPageChange(search.page + 1)}
        >
          Next
        </button>
      </nav>
      {data && search.page === 10_000 && data.total_pages > 10_000 && (
        <p>Refine your filters to see more results.</p>
      )}
    </>
  )
}
