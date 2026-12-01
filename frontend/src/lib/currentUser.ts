import { api, type ProfileData, type User } from './api.ts'

export async function loadUserAvatar(user: User) {
  try {
    const profile = await api<ProfileData>(
      '/api/v1/profiles/me',
      { cache: 'no-store' },
    )

    return {
      ...user,
      avatar_url: profile.avatar_url,
    }
  } catch {
    return user
  }
}
