import { api, type Top10Entry } from './api.ts'
import type { CatalogSong } from './searchApi.ts'

export function addCatalogSongToTop10(
  userId: number,
  song: CatalogSong,
  rank: number,
  signal: AbortSignal,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10`, {
    method: 'POST',
    body: JSON.stringify({
      song: {
        provider: song.provider,
        provider_id: song.provider_id ?? `${song.provider}-${song.id}`,
        title: song.title,
        artist: song.artist,
        album: song.album,
        cover_url: song.cover_url,
        duration_ms: song.duration_ms,
      },
      rank,
    }),
    signal,
  })
}

export function addManualSongToTop10(
  userId: number,
  title: string,
  artist: string,
  rank: number,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10`, {
    method: 'POST',
    body: JSON.stringify({
      song: {
        provider: 'manual',
        provider_id: `manual-${globalThis.crypto.randomUUID()}`,
        title,
        artist,
      },
      rank,
    }),
  })
}

export function removeTop10Entry(
  userId: number,
  entryId: number,
  signal: AbortSignal,
) {
  return api<void>(`/api/v1/profiles/${userId}/top10/${entryId}`, {
    method: 'DELETE',
    signal,
  })
}
