import { api, type Top10Entry } from './api.ts'

export function addCatalogSongToTop10(
  userId: number,
  songId: number,
  rank: number,
  signal: AbortSignal,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10`, {
    method: 'POST',
    body: JSON.stringify({ song_id: songId, rank }),
    signal,
  })
}
