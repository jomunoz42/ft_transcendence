import { api, type ProfileData, type Song, type Top10Entry } from './api.ts'
import { initialSearch, searchSongs, type CatalogSong } from './searchApi.ts'

function needsSongDetails(entry: Top10Entry) {
  return !entry.song?.title || !entry.song.artist
}

function songDetails(song: CatalogSong): Song {
  return {
    provider_id: song.provider_id,
    title: song.title,
    artist: song.artist,
    album: song.album,
    cover_url: song.cover_url,
    duration_ms: song.duration_ms,
  }
}

async function catalogSongsById(
  songIds: Set<number>,
  signal?: AbortSignal,
) {
  const songs = new Map<number, CatalogSong>()
  let page = 1

  while (songIds.size > songs.size) {
    const result = await searchSongs({
      ...initialSearch,
      page,
      page_size: 100,
    }, signal)

    for (const song of result.items) {
      if (songIds.has(song.id)) songs.set(song.id, song)
    }

    if (page >= result.total_pages || page >= 10_000) break

    page += 1
  }

  return songs
}

async function hydrateTop10(
  profile: ProfileData,
  signal?: AbortSignal,
) {
  const entries = profile.top10_entries ?? []
  const missingIds = new Set(
    entries.filter(needsSongDetails).map((entry) => entry.song_id),
  )

  if (missingIds.size === 0) return profile

  const songs = await catalogSongsById(missingIds, signal)

  return {
    ...profile,
    top10_entries: entries.map((entry) => {
      const song = songs.get(entry.song_id)

      if (!song) return entry

      return { ...entry, song: songDetails(song) }
    }),
  }
}

export async function loadProfile(signal?: AbortSignal) {
  const profile = await api<ProfileData>('/api/v1/profiles/me', { signal })

  try {
    return await hydrateTop10(profile, signal)
  } catch (reason) {
    if (signal?.aborted) throw reason

    return profile
  }
}
