import type { FormEventHandler } from 'react'

import type { ProfileData } from '../lib/api.ts'
import type { SongDraft } from '../lib/top10Editor.ts'
import type { SpotifySong } from '../lib/top10Api.ts'
import SectionHeading from './SectionHeading.tsx'
import SongRows from './SongRows.tsx'
import SpotifySongSearch from './SpotifySongSearch.tsx'
import Top10Editor from './Top10.tsx'

type Props = {
  profile: ProfileData | null
  loading: boolean
  error: string
  editing: boolean
  pickerOpen: boolean
  draft: SongDraft[]
  saving: boolean
  removing: boolean
  adding: boolean
  message: string
  actionError: string
  onToggleEditor: () => void
  onOpenPicker: () => void
  onClosePicker: () => void
  onSelectSong: (song: SpotifySong) => Promise<void>
  isSongSelected: (song: SpotifySong) => boolean
  onSubmit: FormEventHandler<HTMLFormElement>
  onMoveSong: (index: number, direction: -1 | 1) => void
  onRemoveSong: (index: number) => void
}

function headerButtonLabel(editing: boolean, pickerOpen: boolean) {
  if (editing || pickerOpen) return 'Cancel'

  return 'Edit list'
}

export default function HomeTop10Section({
  profile,
  loading,
  error,
  editing,
  pickerOpen,
  draft,
  saving,
  removing,
  adding,
  message,
  actionError,
  onToggleEditor,
  onOpenPicker,
  onClosePicker,
  onSelectSong,
  isSongSelected,
  onSubmit,
  onMoveSong,
  onRemoveSong,
}: Props) {
  function searchAction(song: SpotifySong) {
    let label = 'Add'
    let disabled = adding

    if (adding) label = 'Adding…'
    if (isSongSelected(song)) {
      label = 'In Top 10'
      disabled = true
    }

    return (
      <button
        className="button button-outline"
        type="button"
        disabled={disabled}
        aria-label={`Add ${song.title} by ${song.artist} to your Top 10`}
        onClick={() => void onSelectSong(song)}
      >
        {label}
      </button>
    )
  }

  function content() {
    if (pickerOpen) {
      return (
        <>
          <SpotifySongSearch
            busy={adding}
            hint="Search Spotify and choose one song to add to the first available rank."
            renderAction={searchAction}
          />
          {message && <p className="social-state" role="status">{message}</p>}
        </>
      )
    }

    if (editing) {
      return (
        <Top10Editor
          draft={draft}
          saving={saving}
          removing={removing}
          message={message}
          onSubmit={onSubmit}
          onMoveSong={onMoveSong}
          onRemoveSong={onRemoveSong}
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
    if (editing || pickerOpen) return null

    const entries = profile?.top10_entries ?? []

    return (
      <>
        {entries.length < 10 && (
          <button
            className="add-song"
            type="button"
            disabled={loading || Boolean(error)}
            onClick={onOpenPicker}
          >
            ＋ <span>Add a song to your list</span>
          </button>
        )}
        {message && <p className="social-state" role="status">{message}</p>}
      </>
    )
  }

  function headerAction() {
    let action = onToggleEditor

    if (pickerOpen) action = onClosePicker

    return (
      <button
        className="button button-outline"
        type="button"
        disabled={adding || (!editing && !pickerOpen && (loading || Boolean(error) || !Array.isArray(profile?.top10_entries)))}
        onClick={action}
      >
        {headerButtonLabel(editing, pickerOpen)}
      </button>
    )
  }

  return (
    <section className="card top10-card">
      <SectionHeading title="Your Top 10" action={headerAction()} />
      {content()}
      {actions()}
      {actionError && <p className="social-state" role="alert">{actionError}</p>}
    </section>
  )
}
