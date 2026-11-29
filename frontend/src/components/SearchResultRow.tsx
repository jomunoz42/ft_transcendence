import type { Top10Entry } from '../lib/api.ts'
import { durationLabel } from '../lib/format.ts'
import type { CatalogSong } from '../lib/searchApi.ts'

type Props = {
  song: CatalogSong
  top10Entry?: Top10Entry
  top10Full: boolean
  working: boolean
  top10Ready: boolean
  onToggle: (song: CatalogSong) => void
}

function buttonLabel(top10Entry: Top10Entry | undefined, top10Full: boolean, working: boolean) {
  if (working && top10Entry) return 'Removing…'
  if (working) return 'Adding…'
  if (top10Entry) return 'Remove from Top 10'
  if (top10Full) return 'Top 10 full'

  return 'Add to Top 10'
}

function buttonAriaLabel(song: CatalogSong, top10Entry: Top10Entry | undefined) {
  if (top10Entry) {
    return `Remove ${song.title} by ${song.artist} from Top 10`
  }

  return `Add ${song.title} by ${song.artist} to Top 10`
}

export default function SearchResultRow({
  song,
  top10Entry,
  top10Full,
  working,
  top10Ready,
  onToggle,
}: Props) {
  let album = song.album

  if (!album) album = 'Album unknown'

  const disabled = !top10Ready || working || (top10Full && !top10Entry)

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
      <button
        className="button button-outline search-add-button"
        type="button"
        disabled={disabled}
        aria-label={buttonAriaLabel(song, top10Entry)}
        onClick={() => onToggle(song)}
      >
        {buttonLabel(top10Entry, top10Full, working)}
      </button>
    </li>
  )
}
