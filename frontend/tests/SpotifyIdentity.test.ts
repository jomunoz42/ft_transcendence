import { describe, expect, it } from 'vitest'

import type { Top10Entry } from '../src/lib/api.ts'
import {
  findSpotifyTop10Entry,
  type SpotifySong,
} from '../src/lib/top10Api.ts'

const spotifySong: SpotifySong = {
  provider_id: 'shared-id',
  title: 'Spotify result',
  artist: 'Test Artist',
}

function entry(id: number, provider: string): Top10Entry {
  return {
    id,
    rank: id,
    song_id: id,
    song: {
      provider,
      provider_id: 'shared-id',
      title: `${provider} song`,
      artist: 'Test Artist',
    },
  }
}

describe('Spotify Top 10 identity', () => {
  it('does not match a manual row with the same provider_id', () => {
    expect(findSpotifyTop10Entry([entry(1, 'manual')], spotifySong)).toBeUndefined()
  })

  it('matches provider and provider_id together', () => {
    expect(findSpotifyTop10Entry([entry(1, 'manual'), entry(2, 'spotify')], spotifySong)?.id)
      .toBe(2)
  })
})
