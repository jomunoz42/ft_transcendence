import SpotifySongSearch from '../components/SpotifySongSearch.tsx'

type Props = {
  onSessionExpired: () => void
}

export default function SearchPage({ onSessionExpired }: Props) {
  return (
    <section className="card search-page" aria-labelledby="song-search-title">
      <h2 id="song-search-title">Search songs</h2>
      <SpotifySongSearch onSessionExpired={onSessionExpired} />
    </section>
  )
}
