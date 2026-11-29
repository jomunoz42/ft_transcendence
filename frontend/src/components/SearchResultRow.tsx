import { durationLabel } from '../lib/format.ts'
import type { CatalogSong } from '../lib/searchApi.ts'

type Props = {
  song: CatalogSong
}

export default function SearchResultRow({ song }: Props) {
  let album = song.album

  if (!album) album = 'Album unknown'

  return (
    <li>
      <div className="search-song-info">
        <strong>{song.title}</strong>
        <span>{song.artist}</span>
        <span>{album}</span>
      </div>
      <div className="search-song-meta">
        <span>{song.provider}</span>
        <span>{durationLabel(song.duration_ms ?? undefined)}</span>
      </div>
    </li>
  )
}
