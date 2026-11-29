import type { FormEventHandler } from 'react'

import type { ProfileData } from '../lib/api.ts'
import SectionHeading from './SectionHeading.tsx'
import SongRows from './SongRows.tsx'
import Top10Editor, { type SongDraft } from './Top10.tsx'

type Props = {
  profile: ProfileData | null
  loading: boolean
  error: string
  editing: boolean
  draft: SongDraft[]
  saving: boolean
  removing: boolean
  message: string
  onToggleEditor: () => void
  onOpenEditor: () => void
  onSubmit: FormEventHandler<HTMLFormElement>
  onTitleChange: (index: number, title: string) => void
  onArtistChange: (index: number, artist: string) => void
  onMoveSong: (index: number, direction: -1 | 1) => void
  onRemoveSong: (index: number) => void
  onAddSong: () => void
}

function editorButtonLabel(editing: boolean) {
  if (editing) return 'Cancel'

  return 'Edit list'
}

export default function HomeTop10Section({
  profile,
  loading,
  error,
  editing,
  draft,
  saving,
  removing,
  message,
  onToggleEditor,
  onOpenEditor,
  onSubmit,
  onTitleChange,
  onArtistChange,
  onMoveSong,
  onRemoveSong,
  onAddSong,
}: Props) {
  function content() {
    if (editing) {
      return (
        <Top10Editor
          draft={draft}
          saving={saving}
          removing={removing}
          message={message}
          onSubmit={onSubmit}
          onTitleChange={onTitleChange}
          onArtistChange={onArtistChange}
          onMoveSong={onMoveSong}
          onRemoveSong={onRemoveSong}
          onAddSong={onAddSong}
        />
      )
    }

    if (loading) return <p className="social-state">Loading your Top 10…</p>
    if (error) return <p className="social-state" role="alert">{error}</p>

    const entries = profile?.top10_entries

    if (entries && entries.length > 0) return <SongRows entries={entries} />

    return (
      <div className="empty-top10">
        <p className="social-state">Your Top 10 is empty. Add the songs you love.</p>
      </div>
    )
  }

  function actions() {
    if (editing) return null

    return (
      <>
        <button className="add-song" type="button" onClick={onOpenEditor}>
          ＋ <span>Add a song to your list</span>
        </button>
        {message && <p className="social-state" role="status">{message}</p>}
      </>
    )
  }

  const editorButton = (
    <button className="button button-outline" type="button" onClick={onToggleEditor}>
      {editorButtonLabel(editing)}
    </button>
  )

  return (
    <section className="card top10-card">
      <SectionHeading title="Your Top 10" action={editorButton} />
      {content()}
      {actions()}
    </section>
  )
}
