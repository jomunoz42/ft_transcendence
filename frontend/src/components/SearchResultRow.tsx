import type { ReactNode } from 'react'

import { durationLabel } from '../lib/format.ts'
import type { CatalogSong } from '../lib/searchApi.ts'

type Props = {
  song: CatalogSong
  action: ReactNode
}

export default function SearchResultRow({ song, action }: Props) {
  let album = 'Album unknown'

  if (song.album) album = song.album

  return (
    <li>
      <div className="search-song-info">
        <strong>{song.title}</strong>
        <span>{song.artist}</span>
        <span>{album}</span>
      </div>
      <div className="search-song-end">
        <div className="search-song-meta">
          <span>{song.provider}</span>
          <span>{durationLabel(song.duration_ms ?? undefined)}</span>
          <span>
            Added <time dateTime={song.created_at}>
              {new Date(song.created_at).toLocaleDateString()}
            </time>
          </span>
        </div>
        {action}
      </div>
    </li>
  )
}
