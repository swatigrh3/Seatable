import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Armchair,
  ArrowLeftRight,
  BusFront,
  CalendarDays,
  CheckCircle2,
  Clock3,
  History,
  Sparkles,
  X,
} from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { api, formatDate } from '../services/api'
import { ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

const preferenceOptions = [
  'Window',
  'Aisle',
  'Front',
  'Rear',
  'Lower berth',
  'Middle berth',
  'Upper berth',
  'Side lower berth',
  'Side upper berth',
]

function PreferencesDialog({ passenger, onClose, onSaved }) {
  const [primary, setPrimary] = useState(passenger.primary_preference || 'Window')
  const [secondary, setSecondary] = useState(passenger.secondary_preference || '')
  const [accessibility, setAccessibility] = useState(passenger.accessibility_preference || '')
  const [willing, setWilling] = useState(Boolean(passenger.willing_to_exchange))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [saving, onClose])

  async function savePreferences(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await api.updatePreferences(passenger.id, {
        primary_preference: primary,
        secondary_preference: secondary || null,
        accessibility_preference: accessibility || null,
        willing_to_exchange: willing,
      })
      onSaved()
      onClose()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={saving ? undefined : onClose}>
      <form className="dialog-card preferences-dialog" role="dialog" aria-modal="true" aria-labelledby="preferences-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={savePreferences}>
        <button type="button" className="icon-button dialog-close" aria-label="Close" autoFocus disabled={saving} onClick={onClose}><X size={18} /></button>
        <span className="dialog-icon"><Armchair size={20} /></span>
        <h2 id="preferences-title">Seat preferences</h2>
        <p>Choose what matters most. Your choices are saved to this sample passenger profile.</p>
        <label className="field-label" htmlFor="primary-seat-preference">First choice</label>
        <select id="primary-seat-preference" value={primary} onChange={(event) => {
          setPrimary(event.target.value)
          if (event.target.value === secondary) setSecondary('')
        }} required>
          {preferenceOptions.map((option) => <option key={option}>{option}</option>)}
        </select>
        <label className="field-label" htmlFor="secondary-seat-preference">Second choice <span>OPTIONAL</span></label>
        <select id="secondary-seat-preference" value={secondary} onChange={(event) => setSecondary(event.target.value)}>
          <option value="">No second preference</option>
          {preferenceOptions.filter((option) => option !== primary).map((option) => <option key={option}>{option}</option>)}
        </select>
        <label className="field-label" htmlFor="accessibility-seat-preference">Accessibility seat preference <span>OPTIONAL</span></label>
        <select id="accessibility-seat-preference" value={accessibility} onChange={(event) => setAccessibility(event.target.value)}>
          <option value="">No additional preference</option>
          <option>Front</option><option>Lower berth</option><option>Side lower berth</option>
        </select>
        <p className="form-help">Seat location only; no medical information is requested.</p>
        <label className="checkbox-field"><input type="checkbox" checked={willing} onChange={(event) => setWilling(event.target.checked)} /><span>I’m open to exchanging my seat</span></label>
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button></div>
      </form>
    </div>
  )
}

export function Dashboard() {
  const { activePassenger, passengerId, passengerLoadComplete, refreshKey, refresh } = usePassenger()
  const [showPreferences, setShowPreferences] = useState(false)
  const [journey, setJourney] = useState(null)
  const [stops, setStops] = useState([])
  const [requests, setRequests] = useState([])
  const [history, setHistory] = useState([])
  const [activity, setActivity] = useState([])
  const [error, setError] = useState('')
  const [loadedKey, setLoadedKey] = useState('')
  const requestKey = `${passengerId}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!activePassenger || !passengerId) return undefined
    Promise.all([api.journeys(), api.stops(activePassenger.journey_id), api.requests(passengerId), api.history(passengerId), api.activity(passengerId)])
      .then(([journeys, journeyStops, passengerRequests, passengerHistory, passengerActivity]) => {
        if (!live) return
        setJourney(journeys.find((item) => item.id === activePassenger.journey_id))
        setStops(journeyStops)
        setRequests(passengerRequests)
        setHistory(passengerHistory)
        setActivity(passengerActivity)
        setError('')
      })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedKey(requestKey) })
    return () => { live = false }
  }, [activePassenger, passengerId, refreshKey, requestKey])

  const loading = loadedKey !== requestKey
  if (!activePassenger && passengerLoadComplete && !loading) {
    return <div className="empty-page"><PageHeader eyebrow="YOUR JOURNEY" title="Welcome to Seatable" description="The demo passenger service could not load." /><ErrorState message={error || 'Start the backend and retry to load fictional sample passengers.'} onRetry={refresh} /></div>
  }
  if (loading) return <><PageHeader eyebrow="YOUR JOURNEY" title="Good morning" description="Your travel, thoughtfully arranged." /><LoadingState /></>
  if (error) return <><PageHeader eyebrow="YOUR JOURNEY" title="Your journey is unavailable" description="We could not load the latest passenger and trip information." /><ErrorState message={error} onRetry={refresh} /></>

  const pendingCount = requests.filter((request) => request.status === 'pending' && request.receiver_id === passengerId).length
  const acceptedCount = requests.filter((request) => request.status === 'accepted').length
  const completedCount = history.filter((item) => item.status === 'completed').length
  const boardingStop = stops[0]?.station_name || 'Boarding stop'
  const destinationStop = stops[stops.length - 1]?.station_name || 'Destination'
  const shortCode = (name) => name.split(/\s+/).map((part) => part[0]).join('').toUpperCase()
  const willingToExchange = Boolean(activePassenger.willing_to_exchange)

  return (
    <div className="dashboard-page">
      <PageHeader
        eyebrow="YOUR JOURNEY"
        title={`Good morning, ${activePassenger.name.split(' ')[0]}`}
        description="A little more comfortable, one seat at a time."
        action={<div className="dashboard-heading-actions"><button className="button button-secondary preferences-button" onClick={() => setShowPreferences(true)}>Preferences</button><span className="live-status"><i /> Sample journey</span></div>}
      />
      <section className="ticket-card" aria-label="Digital journey ticket">
        <div className="ticket-main">
          <div className="ticket-topline"><span className="ticket-brand"><BusFront size={15} /> SEATABLE JOURNEY PASS</span><span className="ticket-date"><CalendarDays size={15} />{formatDate(journey?.travel_date)}</span></div>
          <div className="ticket-route">
            <div className="route-stop"><strong>{shortCode(boardingStop)}</strong><span>{boardingStop}</span></div>
            <div className="route-track"><span className="route-point" /><span className="route-line" /><BusFront size={17} /><span className="route-line" /><span className="route-point" /><small>{Math.max(stops.length - 1, 0)} route segments</small></div>
            <div className="route-stop route-stop-end"><strong>{shortCode(destinationStop)}</strong><span>{destinationStop}</span></div>
          </div>
          <div className="ticket-details">
            <div><span>JOURNEY</span><strong>{journey?.journey_number || '—'}</strong></div>
            <div><span>BOARDING</span><strong>{boardingStop}</strong></div>
            <div><span>DESTINATION</span><strong>{destinationStop}</strong></div>
            <div><span>TRAVEL DATE</span><strong>{formatDate(journey?.travel_date)}</strong></div>
          </div>
        </div>
        <div className="ticket-seat">
          <span className="ticket-seat-label">YOUR SEAT</span>
          <strong>{activePassenger.seat_number}</strong>
          <span className="seat-type-badge"><Armchair size={13} />{activePassenger.seat_type}</span>
          <span className="ticket-preference">Prefer <b>{activePassenger.primary_preference}</b></span>
        </div>
        <div className="ticket-notch ticket-notch-top" /><div className="ticket-notch ticket-notch-bottom" />
      </section>

      <div className="stat-grid">
        <article className="stat-card"><span className="stat-icon stat-icon-lime"><Sparkles size={17} /></span><span className="stat-label">PENDING FOR YOU</span><strong>{pendingCount}</strong><small>Incoming requests</small></article>
        <article className="stat-card"><span className="stat-icon stat-icon-sand"><Clock3 size={17} /></span><span className="stat-label">IN PROGRESS</span><strong>{acceptedCount}</strong><small>Accepted exchanges</small></article>
        <article className="stat-card"><span className="stat-icon stat-icon-blue"><CheckCircle2 size={17} /></span><span className="stat-label">COMPLETED</span><strong>{completedCount}</strong><small>From your history</small></article>
        <article className="stat-card stat-availability"><div className="availability-head"><span className="stat-label">EXCHANGE STATUS</span><span className={`availability-open ${willingToExchange ? '' : 'availability-closed'}`}>{willingToExchange && <i />}{willingToExchange ? 'Open' : 'Paused'}</span></div><strong>{willingToExchange ? 'Open to exchange' : 'Not exchanging'}</strong><small>{willingToExchange ? 'You have indicated you are open to exchange' : 'You have turned exchange off'}</small></article>
      </div>

      <div className="dashboard-lower">
        <section className="route-card">
          <div className="section-heading"><div><p className="eyebrow">YOUR ROUTE</p><h2>Journey overview</h2></div><Link className="inline-link" to="/seats">Explore seats <ArrowRight size={15} /></Link></div>
          <div className="vertical-route">
            {stops.map((stop, index) => <div className={`vertical-stop ${index === 0 || index === stops.length - 1 ? 'vertical-stop-end' : ''}`} key={stop.id}><span className="vertical-dot" /><div><strong>{stop.station_name}</strong><small>{index === 0 ? 'Boarding point' : index === stops.length - 1 ? 'Destination' : `Stop ${index + 1}`}</small></div></div>)}
          </div>
          <div className="route-footer"><span><CalendarDays size={15} />{formatDate(journey?.travel_date)}</span><span><BusFront size={15} />{journey?.transport_type} · {journey?.journey_number} · Coach {activePassenger.coach}</span></div>
        </section>
        <section className="recommended-card">
          <div className="section-heading"><div><p className="eyebrow">A BETTER FIT</p><h2>Find your preferred seat</h2></div><span className="recommend-icon"><Armchair size={19} /></span></div>
          <div className="recommend-art" aria-hidden="true"><div className="recommend-seat seat-drawing-a"><span>YOURS</span></div><ArrowLeftRight size={22} /><div className="recommend-seat seat-drawing-b"><span>PREFERRED</span></div></div>
          <p className="recommend-copy">Your saved preference is <b>{activePassenger.primary_preference?.toLowerCase()}</b>. Explore the coach layout to see what’s available.</p>
          <Link to="/seat-exchange" className="button button-primary recommend-cta">Find compatible exchanges <ArrowRight size={16} /></Link>
          <div className="algorithm-note"><Sparkles size={15} /><span>Live matches reflect your saved journey, preferences, and seat availability.</span></div>
        </section>
      </div>
      <section className="dashboard-activity">
        <div className="section-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Your exchange timeline</h2></div><Link className="inline-link" to="/history">View history <ArrowRight size={15} /></Link></div>
        {activity.length ? activity.slice(0, 3).map((item) => (
          <div className="dashboard-activity-row" key={item.id}><span className="activity-dot" /><div><strong>{item.action.replaceAll('_', ' ')}</strong><span>{item.details} · {item.sender_name} / {item.receiver_name} · Seats {item.offered_seat_number} ↔ {item.requested_seat_number}</span></div><time>{formatDate(item.timestamp.slice(0, 10))}</time></div>
        )) : <p className="activity-empty"><History size={15} />No exchange activity has been recorded for this passenger yet.</p>}
      </section>
      <p className="demo-disclaimer"><span aria-hidden="true">ⓘ</span> Fictional sample journey only. Seatable is not connected to a transport operator.</p>
      {showPreferences && <PreferencesDialog passenger={activePassenger} onClose={() => setShowPreferences(false)} onSaved={refresh} />}
    </div>
  )
}
