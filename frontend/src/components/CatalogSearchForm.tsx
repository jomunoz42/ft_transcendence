import type { FormEvent } from 'react'

import type { SongSearch } from '../lib/searchApi.ts'

export type SearchDraft = {
  q: string
  artist: string
  album: string
  provider: string
}

type Props = {
  draft: SearchDraft
  search: SongSearch
  onDraftChange: (field: keyof SearchDraft, value: string) => void
  onSearchChange: (changes: Partial<SongSearch>) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onReset: () => void
}

export default function CatalogSearchForm({
  draft,
  search,
  onDraftChange,
  onSearchChange,
  onSubmit,
  onReset,
}: Props) {
  return (
    <>
      <form onSubmit={onSubmit} className="song-search-form" aria-label="Song search">
        <label className="search-query">
          Search title, artist or album
          <input
            type="search"
            maxLength={200}
            value={draft.q}
            onChange={(event) => onDraftChange('q', event.target.value)}
          />
        </label>
        <label>
          Artist
          <input
            maxLength={200}
            value={draft.artist}
            onChange={(event) => onDraftChange('artist', event.target.value)}
          />
        </label>
        <label>
          Album
          <input
            maxLength={200}
            value={draft.album}
            onChange={(event) => onDraftChange('album', event.target.value)}
          />
        </label>
        <label>
          Provider
          <input
            maxLength={50}
            placeholder="Any provider"
            list="song-providers"
            value={draft.provider}
            onChange={(event) => onDraftChange('provider', event.target.value)}
          />
          <datalist id="song-providers">
            <option value="manual" />
            <option value="spotify" />
          </datalist>
        </label>
        <div className="search-actions">
          <button className="button button-dark" type="submit">Search</button>
          <button className="button button-outline" type="button" onClick={onReset}>
            Clear filters
          </button>
        </div>
      </form>

      <div className="search-controls">
        <label>
          Sort by
          <select
            value={search.sort}
            onChange={(event) => onSearchChange({
              sort: event.target.value as SongSearch['sort'],
              page: 1,
            })}
          >
            <option value="title">Title</option>
            <option value="artist">Artist</option>
            <option value="created_at">Date added</option>
          </select>
        </label>
        <label>
          Direction
          <select
            value={search.order}
            onChange={(event) => onSearchChange({
              order: event.target.value as SongSearch['order'],
              page: 1,
            })}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </label>
        <label>
          Results per page
          <select
            value={search.page_size}
            onChange={(event) => onSearchChange({
              page_size: Number(event.target.value),
              page: 1,
            })}
          >
            {[10, 20, 50, 100].map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
        </label>
      </div>
    </>
  )
}
