export type SongDraft = {
  entryId: number
  songId: number
  title: string
  artist: string
}

type Props = {
  draft: SongDraft[]
  removing: boolean
  message: string
  onRemoveSong: (index: number) => void
}

type RowProps = {
  song: SongDraft
  index: number
  removing: boolean
  onRemoveSong: (index: number) => void
}

function SongEditorRow({ song, index, removing, onRemoveSong }: RowProps) {
  const rank = String(index + 1).padStart(2, '0')

  return (
    <div className="top10-edit-row">
      <span className="song-rank">{rank}</span>
      <span className="top10-edit-song">
        <strong>{song.title}</strong>
        <small>{song.artist}</small>
      </span>
      <button
        type="button"
        className="editor-icon-button remove-song"
        aria-label="Remove song"
        disabled={removing}
        onClick={() => onRemoveSong(index)}
      >
        ×
      </button>
    </div>
  )
}

export default function Top10Editor({ draft, removing, message, onRemoveSong }: Props) {
  return (
    <div className="top10-editor">
      <p className="editor-hint">Remove songs you no longer want in your Top 10.</p>
      {draft.map((song, index) => (
        <SongEditorRow
          key={song.entryId}
          song={song}
          index={index}
          removing={removing}
          onRemoveSong={onRemoveSong}
        />
      ))}
      {message && <span className="social-state" role="status">{message}</span>}
    </div>
  )
}
