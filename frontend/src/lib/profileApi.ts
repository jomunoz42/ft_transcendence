import { api, type ProfileData, type Top10Entry } from './api.ts'

export async function loadProfile(
  userId: number,
  signal?: AbortSignal,
) {
  const [profile, top10Entries] = await Promise.all([
    api<ProfileData>('/api/v1/profiles/me', { signal }),
    api<Top10Entry[]>(`/api/v1/profiles/${userId}/top10`, { signal }),
  ])

  return {
    ...profile,
    top10_entries: top10Entries,
  }
}
