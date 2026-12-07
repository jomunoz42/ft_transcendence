import { getErrorMessage, type ProfileData } from './api.ts'
import {
  compareTop10ByRank,
  top10SongArtist,
  top10SongTitle,
} from './format.ts'
import { loadProfile } from './profileApi.ts'
import { removeTop10Entry, saveTop10Order } from './top10Api.ts'

export type SongDraft = {
  entryId: number
  songId: number
  title: string
  artist: string
}

export function createTop10Draft(profile: ProfileData | null): SongDraft[] {
  const orderedEntries = [...(profile?.top10_entries ?? [])]
  orderedEntries.sort(compareTop10ByRank)

  return orderedEntries.map((entry) => ({
    entryId: entry.id,
    songId: entry.song_id,
    title: top10SongTitle(entry),
    artist: top10SongArtist(entry),
  }))
}

export function moveTop10Draft(
  draft: SongDraft[],
  index: number,
  direction: -1 | 1,
) {
  const targetIndex = index + direction

  if (targetIndex < 0 || targetIndex >= draft.length) {
    return draft
  }

  const reorderedDraft = [...draft]
  const currentSong = reorderedDraft[index]

  reorderedDraft[index] = reorderedDraft[targetIndex]
  reorderedDraft[targetIndex] = currentSong

  return reorderedDraft
}

type SaveResult = {
  profile: ProfileData | null
  error: string
}

export async function saveTop10Draft(
  userId: number,
  profile: ProfileData | null,
  draft: SongDraft[],
): Promise<SaveResult> {
  const entries = profile?.top10_entries ?? []
  const draftEntryIds = new Set(draft.map((song) => song.entryId))
  const removedEntries = entries.filter((entry) => !draftEntryIds.has(entry.id))
  const orderedEntryIds = draft.map((song) => song.entryId)

  try {
    for (const entry of removedEntries) {
      await removeTop10Entry(userId, entry.id, new AbortController().signal)
    }

    if (removedEntries.length > 0) {
      const freshProfile = await loadProfile(userId)
      const freshEntries = freshProfile.top10_entries ?? []
      await saveTop10Order(userId, freshEntries, orderedEntryIds)
    } else {
      const remainingEntries = entries.filter((entry) => draftEntryIds.has(entry.id))
      await saveTop10Order(userId, remainingEntries, orderedEntryIds)
    }

    const refreshedProfile = await loadProfile(userId)

    return { profile: refreshedProfile, error: '' }
  } catch (reason) {
    let refreshedProfile: ProfileData | null = null

    try {
      refreshedProfile = await loadProfile(userId)
    } catch {
      // Keep the original save error when recovery also fails.
    }

    return {
      profile: refreshedProfile,
      error: getErrorMessage(reason, 'Could not save your Top 10.'),
    }
  }
}
