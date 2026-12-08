import SectionHeading from './SectionHeading.tsx'
import SongRows from './SongRows.tsx'
import type { Top10Entry } from '../lib/api.ts'

type MemberTop10Props = {
  displayName: string
  entries?: Top10Entry[]
}

export default function MemberTop10({
  displayName,
  entries,
}: MemberTop10Props) {
  function renderSongs() {
    if (!entries) {
      return (
        <p className="social-state">
          This Top 10 is private.
        </p>
      )
    }

    if (entries.length === 0) {
      return (
        <p className="social-state">
          This listener has not added songs yet.
        </p>
      )
    }

    return <SongRows entries={entries} />
  }

  return (
    <section className="card top10-card">
      <SectionHeading
        eyebrow="TOP 10"
        title={`${displayName}'s list`}
      />

      {renderSongs()}
    </section>
  )
}
