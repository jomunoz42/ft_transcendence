import { api, type Top10Entry } from './api.ts'

export type SpotifySong = {
  provider_id: string
  title: string
  artist: string
  album?: string | null
  cover_url?: string | null
  duration_ms?: number | null
}

export function searchSpotifySongs(
  query: string,
  signal: AbortSignal,
) {
  const params = new URLSearchParams({ q: query })

  return api<SpotifySong[]>(`/api/v1/songs/search?${params}`, { signal })
}

export function loadTop10Entries(
  userId: number,
  signal?: AbortSignal,
) {
  return api<Top10Entry[]>(`/api/v1/profiles/${userId}/top10`, { signal })
}

export function addSpotifyTop10Entry(
  userId: number,
  song: SpotifySong,
  rank: number,
  signal?: AbortSignal,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10`, {
    method: 'POST',
    body: JSON.stringify({
      song: {
        provider_id: song.provider_id,
        title: song.title,
        artist: song.artist,
        album: song.album ?? null,
        cover_url: song.cover_url ?? null,
        duration_ms: song.duration_ms ?? null,
      },
      rank,
    }),
    signal,
  })
}

export function addCatalogTop10Entry(
  userId: number,
  songId: number,
  rank: number,
  signal?: AbortSignal,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10`, {
    method: 'POST',
    body: JSON.stringify({ song_id: songId, rank }),
    signal,
  })
}

export function findSpotifyTop10Entry(
  entries: Top10Entry[],
  song: SpotifySong,
) {
  return entries.find((entry) => {
    return entry.song?.provider === 'spotify' &&
      entry.song.provider_id === song.provider_id
  })
}

export function firstAvailableRank(entries: Top10Entry[] = []) {
  const usedRanks = new Set(entries.map((entry) => entry.rank))

  for (let rank = 1; rank <= 10; rank += 1) {
    if (!usedRanks.has(rank)) return rank
  }

  return null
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

export function moveTop10Entry(
  userId: number,
  entryId: number,
  rank: number,
) {
  return api<Top10Entry>(`/api/v1/profiles/${userId}/top10/${entryId}`, {
    method: 'POST',
    body: JSON.stringify({ rank }),
  })
}

export async function saveTop10Order(
  userId: number,
  entries: Top10Entry[],
  orderedEntryIds: number[],
) {
  const rankByEntryId = new Map(entries.map((entry) => [entry.id, entry.rank]))
  const entryIdByRank = new Map(entries.map((entry) => [entry.rank, entry.id]))

  for (const [index, entryId] of orderedEntryIds.entries()) {
    const targetRank = index + 1
    const currentRank = rankByEntryId.get(entryId)

    if (currentRank === undefined) {
      throw new Error('Could not find a Top 10 entry while saving its order.')
    }

    if (currentRank === targetRank) {
      continue
    }

    const displacedEntryId = entryIdByRank.get(targetRank)

    await moveTop10Entry(userId, entryId, targetRank)

    rankByEntryId.set(entryId, targetRank)
    entryIdByRank.set(targetRank, entryId)

    if (displacedEntryId === undefined) {
      entryIdByRank.delete(currentRank)
      continue
    }

    rankByEntryId.set(displacedEntryId, currentRank)
    entryIdByRank.set(currentRank, displacedEntryId)
  }
}
