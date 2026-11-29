import type { SongSearchResponse } from './searchApi.ts'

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
