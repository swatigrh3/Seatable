import { useEffect, useMemo, useState } from 'react'
import { Armchair, BusFront, MapPin, Sparkles, TrainFront, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePassenger } from '../context/PassengerContext'
import { api } from '../services/api'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

function readMatches(value) {
  if (Array.isArray(value)) return value
  return Array.isArray(value?.matches) ? value.matches : []
}

function MatchDetail({ match, onClose }) {
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="dialog-card match-dialog" role="dialog" aria-modal="true" aria-labelledby="match-detail-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="icon-button dialog-close" aria-label="Close match details" autoFocus onClick={onClose}><X size={18} /></button>
        <p className="eyebrow">MATCH DETAILS</p>
        <h2 id="match-detail-title">{match.name || match.passenger_name || 'Compatible passenger'}</h2>
        <p>Seat {match.seat_number} · {match.seat_type} · Coach {match.coach}</p>
        <div className="match-score-large">{match.compatibility ?? match.score ?? 0}<span>%</span><small>rule-based compatibility</small></div>
        <div className="match-reasons">
          <strong>Why this match?</strong>
          {(match.reasons || []).map((reason, index) => <p key={`${index}-${reason}`}>• {reason}</p>)}
        </div>
        <p className="implementation-footnote">Recommendations explain the recorded preference and journey rules; they are not machine learning.</p>
        <Link className="button button-primary" to="/seat-exchange">Continue in Seat Exchange</Link>
      </section>
    </div>
  )
}

export function MatchesPage() {
  const { passengerId, refreshKey, refresh } = usePassenger()
  const [matches, setMatches] = useState([])
  const [error, setError] = useState(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [seatType, setSeatType] = useState('All seat types')
  const [coach, setCoach] = useState('All coaches')
  const [minimumScore, setMinimumScore] = useState(0)
  const [availableOnly, setAvailableOnly] = useState(true)
  const [accessibilityOnly, setAccessibilityOnly] = useState(false)
  const [sortBy, setSortBy] = useState('score')
  const [selectedMatch, setSelectedMatch] = useState(null)
  const requestKey = `${passengerId}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!passengerId) return undefined
    api.matches(passengerId)
      .then((result) => { if (live) { setMatches(readMatches(result)); setError(null) } })
      .catch((cause) => { if (live) setError(cause) })
      .finally(() => { if (live) setLoadedKey(requestKey) })
    return () => { live = false }
  }, [passengerId, refreshKey, requestKey])

  const loading = loadedKey !== requestKey
  const seatTypes = [...new Set(matches.map((match) => match.seat_type).filter(Boolean))]
  const coaches = [...new Set(matches.map((match) => match.coach).filter(Boolean))]
  const filteredMatches = useMemo(() => {
    const items = matches.filter((match) =>
      (seatType === 'All seat types' || match.seat_type === seatType)
      && (coach === 'All coaches' || match.coach === coach)
      && Number(match.compatibility ?? match.score ?? 0) >= minimumScore
      && (!availableOnly || match.available !== false)
      && (!accessibilityOnly || Boolean(match.accessibility_preference || match.accessibility_compatible)),
    )
    return items.sort((left, right) => {
      if (sortBy === 'seat') return Number(left.seat_number) - Number(right.seat_number)
      if (sortBy === 'location') return String(left.seat_position || '').localeCompare(String(right.seat_position || ''))
      return Number(right.compatibility ?? right.score ?? 0) - Number(left.compatibility ?? left.score ?? 0)
    })
  }, [matches, seatType, coach, minimumScore, availableOnly, accessibilityOnly, sortBy])

  return (
    <div>
      <PageHeader eyebrow="THOUGHTFUL RECOMMENDATIONS" title="Find your seat match." description="Transparent recommendations based on journey fit and seat preferences." />
      <section className="match-filter-panel" aria-label="Filter and sort matches">
        <label className="match-filter"><span>Seat type</span><select value={seatType} onChange={(event) => setSeatType(event.target.value)}><option>All seat types</option>{seatTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
        <label className="match-filter"><span>Coach</span><select value={coach} onChange={(event) => setCoach(event.target.value)}><option>All coaches</option>{coaches.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="match-filter"><span>Sort by</span><select value={sortBy} onChange={(event) => setSortBy(event.target.value)}><option value="score">Highest compatibility</option><option value="seat">Seat number</option><option value="location">Seat location</option></select></label>
        <label className="match-score-filter"><span>Minimum compatibility <b>{minimumScore}%</b></span><input type="range" min="0" max="100" step="10" value={minimumScore} onChange={(event) => setMinimumScore(Number(event.target.value))} aria-label="Minimum compatibility" /></label>
        <label className="filter-checkbox"><input type="checkbox" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} /><span>Available only</span></label>
        <label className="filter-checkbox"><input type="checkbox" checked={accessibilityOnly} onChange={(event) => setAccessibilityOnly(event.target.checked)} /><span>Accessibility preference</span></label>
      </section>
      {loading ? <LoadingState label="Checking match availability…" /> : error ? <ErrorState message={error.message || 'Matches could not be loaded.'} onRetry={refresh} /> : filteredMatches.length ? (
        <div className="match-list">{filteredMatches.map((match) => (
          <article className="match-row" key={match.passenger_id || match.id}>
            <span className="match-avatar">{(match.name || match.passenger_name || 'P').split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>
            <div className="match-person"><strong>{match.name || match.passenger_name}</strong><span><Armchair size={13} /> Seat {match.seat_number} · {match.seat_type} · Coach {match.coach}</span><span><MapPin size={13} />{match.journey_compatibility || 'Journey compatibility checked'}</span></div>
            <div className="match-preference"><small>PREFERS</small><strong>{match.preferred_seat_type || match.primary_preference || 'Seat preference'}</strong></div>
            <div className="match-score"><strong>{match.compatibility ?? match.score}%</strong><span>{match.category || 'Compatible'}</span></div>
            <div className="match-actions"><button className="button button-secondary" onClick={() => setSelectedMatch(match)}>View details</button><Link className="button button-primary" to="/seat-exchange">Request seat</Link></div>
          </article>
        ))}</div>
      ) : error ? null : (
        <section className="matches-empty-state">
          <span className="feature-orbit">{journeysIcon()}</span>
          <EmptyState icon={Sparkles} title={matches.length ? 'No matches fit these filters' : 'No eligible passengers found'}>
            {matches.length ? <button className="text-button" onClick={() => { setSeatType('All seat types'); setCoach('All coaches'); setMinimumScore(0); setAccessibilityOnly(false); setAvailableOnly(true) }}>Clear filters</button> : <span>Recommendations will appear only after the matching service identifies eligible passengers from the database.</span>}
          </EmptyState>
        </section>
      )}
      {selectedMatch && <MatchDetail match={selectedMatch} onClose={() => setSelectedMatch(null)} />}
    </div>
  )
}

function journeysIcon() {
  return <span className="match-transport-icons"><BusFront size={21} /><TrainFront size={21} /></span>
}
