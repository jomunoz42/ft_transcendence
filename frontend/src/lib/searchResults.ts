import type { Top10Entry } from './api.ts'
import type { CatalogSong, SongSearch, SongSearchResponse } from './searchApi.ts'

function includes(value: string | null, query: string) {
  if (value === null) return false

  return value.toLocaleLowerCase().includes(query.toLocaleLowerCase())
}

export function matchesSearch(song: CatalogSong, search: SongSearch) {
  const textMatches = !search.q || [song.title, song.artist, song.album]
    .some((value) => includes(value, search.q))
  const artistMatches = !search.artist || includes(song.artist, search.artist)
  const albumMatches = !search.album || includes(song.album, search.album)

  return textMatches && artistMatches && albumMatches
}

export function top10EntryMatchesSong(entry: Top10Entry, song: CatalogSong) {
  if (entry.song_id === song.id) return true

  return entry.song?.title === song.title && entry.song.artist === song.artist
}

function shouldReplaceSong(
  current: CatalogSong,
  candidate: CatalogSong,
  top10Entries: Top10Entry[] | null,
) {
  const currentIsTop10 = top10Entries?.some((entry) => entry.song_id === current.id) ?? false
  const candidateIsTop10 = top10Entries?.some((entry) => entry.song_id === candidate.id) ?? false

  if (candidateIsTop10 && !currentIsTop10) return true
  if (candidateIsTop10 !== currentIsTop10) return false

  return candidate.provider === 'spotify' && current.provider !== 'spotify'
}

export function uniqueSongs(songs: CatalogSong[], top10Entries: Top10Entry[] | null) {
  const unique: CatalogSong[] = []
  const indexes = new Map<string, number>()

  for (const song of songs) {
    const key = [song.title, song.artist, song.album ?? '']
      .map((value) => value.trim().toLocaleLowerCase())
      .join('\u0000')
    const existingIndex = indexes.get(key)

    if (existingIndex === undefined) {
      indexes.set(key, unique.length)
      unique.push(song)
      continue
    }

    if (shouldReplaceSong(unique[existingIndex], song, top10Entries)) {
      unique[existingIndex] = song
    }
  }

  return unique
}

export function firstAvailableRank(entries: Top10Entry[]) {
  const usedRanks = new Set(entries.map((entry) => entry.rank))

  for (let rank = 1; rank <= 10; rank += 1) {
    if (!usedRanks.has(rank)) return rank
  }

  return null
}

export function displayedResultTotal(
  data: SongSearchResponse,
  visibleItems: CatalogSong[],
) {
  const hiddenItems = data.items.length - visibleItems.length

  return Math.max(visibleItems.length, data.total - hiddenItems)
}

export function emptyResultMessage(data: SongSearchResponse) {
  if (data.items.length === 0 && data.total > 0) {
    return 'This page is empty. Return to a previous page or search again.'
  }
  if (data.total === 0) return 'No songs match. Try changing your search or filters.'

  return 'No songs on this page match the applied search.'
}

export function pageLabel(data: SongSearchResponse) {
  if (data.page <= data.total_pages) return `Page ${data.page} of ${data.total_pages}`

  return `Page ${data.page} is empty`
}

export function resultCountLabel(total: number) {
  if (total === 1) return 'song'

  return 'songs'
}
