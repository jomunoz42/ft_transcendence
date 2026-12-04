import type { FormEventHandler } from 'react'

import type { SongDraft } from '../lib/top10Editor.ts'

type Props = {
  draft: SongDraft[]
  saving: boolean
  removing: boolean
  message: string
  onSubmit: FormEventHandler<HTMLFormElement>
  onMoveSong: (index: number, direction: -1 | 1) => void
  onRemoveSong: (index: number) => void
}

type RowProps = {
  song: SongDraft
  index: number
  totalSongs: number
  saving: boolean
  removing: boolean
  onMoveSong: (index: number, direction: -1 | 1) => void
  onRemoveSong: (index: number) => void
}

function SongEditorRow({
  song,
  index,
  totalSongs,
  saving,
  removing,
  onMoveSong,
  onRemoveSong,
}: RowProps) {
  const rank = String(index + 1).padStart(2, '0')
  const controlsDisabled = saving || removing
  const isFirstSong = index === 0
  const isLastSong = index === totalSongs - 1

  return (
    <div className="top10-edit-row">
      <span className="song-rank">{rank}</span>
      <span className="top10-edit-song">
        <strong>{song.title}</strong>
        <small>{song.artist}</small>
      </span>
      <div className="editor-row-actions">
        <button
          type="button"
          className="editor-icon-button"
          aria-label="Move song up"
          disabled={isFirstSong || controlsDisabled}
          onClick={() => onMoveSong(index, -1)}
        >
          ↑
        </button>
        <button
          type="button"
          className="editor-icon-button"
          aria-label="Move song down"
          disabled={isLastSong || controlsDisabled}
          onClick={() => onMoveSong(index, 1)}
        >
          ↓
        </button>
        <button
          type="button"
          className="editor-icon-button remove-song"
          aria-label="Remove song"
          disabled={controlsDisabled}
          onClick={() => onRemoveSong(index)}
        >
          ×
        </button>
      </div>
    </div>
  )
}

export default function Top10Editor({
  draft,
  saving,
  removing,
  message,
  onSubmit,
  onMoveSong,
  onRemoveSong,
}: Props) {
  let saveButtonLabel = 'Save Top 10'

  if (saving) saveButtonLabel = 'Saving…'

  return (
    <form className="top10-editor" onSubmit={onSubmit}>
      <p className="editor-hint">
        Use the arrows to set the rank or remove songs from your Top 10.
      </p>
      {draft.map((song, index) => (
        <SongEditorRow
          key={song.entryId}
          song={song}
          index={index}
          totalSongs={draft.length}
          saving={saving}
          removing={removing}
          onMoveSong={onMoveSong}
          onRemoveSong={onRemoveSong}
        />
      ))}
      <div className="editor-footer">
        <button className="button button-dark" disabled={saving || removing}>
          {saveButtonLabel}
        </button>
        {message && <span className="social-state" role="status">{message}</span>}
      </div>
    </form>
  )
}
