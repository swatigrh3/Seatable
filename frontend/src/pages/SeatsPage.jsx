import { useEffect, useState } from 'react'
import { Armchair, ArrowLeftRight, BusFront, Info, LockKeyhole, TrainFront, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePassenger } from '../context/PassengerContext'
import { api } from '../services/api'
import { SeatMap } from '../components/SeatMap'
import { ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

export function SeatsPage() {
  const { activePassenger, refreshKey, refresh } = usePassenger()
  const [seats, setSeats] = useState([])
  const [journey, setJourney] = useState(null)
  const [stops, setStops] = useState([])
  const [selectedSeat, setSelectedSeat] = useState(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const requestKey = `${activePassenger?.journey_id || ''}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!activePassenger) return undefined
    Promise.all([api.seats(activePassenger.journey_id), api.journeys(), api.stops(activePassenger.journey_id)])
      .then(([data, journeys, journeyStops]) => { if (live) { setSeats(data); setJourney(journeys.find((item) => item.id === activePassenger.journey_id)); setStops(journeyStops); setError('') } })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedKey(requestKey) })
    return () => { live = false }
  }, [activePassenger, refreshKey, requestKey])
  const loading = loadedKey !== requestKey
  const boardingStop = stops[0]?.station_name || 'Boarding point'
  const destinationStop = stops[stops.length - 1]?.station_name || 'Destination'
  const preferredSeatTypes = [
    activePassenger?.primary_preference,
    activePassenger?.secondary_preference,
    activePassenger?.accessibility_preference,
  ].filter((preference) => preference === 'Window' || preference === 'Aisle')

  function selectedSeatStatus(seat) {
    if (seat.is_locked) return 'Locked'
    if (seat.is_exchanged) return 'Exchanged'
    if (seat.passenger_id === activePassenger?.id) return 'Your current seat'
    if (seat.is_occupied ?? Boolean(seat.passenger_id)) return 'Occupied'
    return 'Available'
  }

  return (
    <div>
      <PageHeader eyebrow="EXPLORE THE COACH" title="A seat with a better view." description="See the real seat layout and current assignments for your sample journey." />
      <div className="journey-strip"><span className="journey-strip-icon">{journey?.transport_type === 'Train' ? <TrainFront size={18} /> : <BusFront size={18} />}</span><div><strong>{journey?.journey_number} · {boardingStop} to {destinationStop}</strong><span>Coach {activePassenger?.coach} · {seats.length} seats · {journey?.transport_type} journey</span></div><span className="journey-strip-tag">LIVE SEAT DATA</span></div>
      {loading ? <LoadingState label="Loading live seat assignments…" /> : error ? <ErrorState message={error} onRetry={refresh} /> : (
        <div className="seat-page-grid">
          <SeatMap
            key={`${activePassenger?.journey_id}:${activePassenger?.coach}`}
            seats={seats}
            currentPassengerId={activePassenger?.id}
            selectedSeatId={selectedSeat?.id}
            onSelect={setSelectedSeat}
            transportType={journey?.transport_type}
            coach={activePassenger?.coach}
            preferredSeatTypes={preferredSeatTypes}
          />
          <aside className="seat-detail-panel">
            <p className="eyebrow">{selectedSeat ? 'SEAT PREVIEW' : 'YOUR ASSIGNMENT'}</p>
            <div className="seat-detail-number">{selectedSeat?.seat_number ?? activePassenger?.seat_number}</div>
            <div className="seat-detail-type"><Armchair size={15} />{selectedSeat?.seat_type ?? activePassenger?.seat_type}</div>
            <div className="detail-divider" />
            {selectedSeat ? (
              <>
                <div className="detail-row"><span>Status</span><strong>{selectedSeatStatus(selectedSeat)}</strong></div>
                <div className="detail-row"><span>Coach</span><strong>{selectedSeat.coach}</strong></div>
                {selectedSeat.passenger_name && <div className="detail-row"><span>Passenger</span><strong><UserRound size={14} />{selectedSeat.passenger_name}</strong></div>}
              </>
            ) : (
              <div className="current-seat-callout"><span><UserRound size={16} />Currently assigned to you</span><p>Choose another seat to preview its type and current status.</p></div>
            )}
            <div className="seat-action-block">
              <span className="seat-action-status"><LockKeyhole size={15} />Requests use live eligibility checks</span>
              <p>Choose a compatible occupied seat in Seat Exchange to send a request. A preview never holds or changes an assignment.</p>
              <Link className="button button-primary" to="/seat-exchange"><ArrowLeftRight size={14} />Open Seat Exchange</Link>
            </div>
            <p className="seat-integrity-note"><Info size={14} />Availability is sourced from SQLite. No seat is held by this preview.</p>
          </aside>
        </div>
      )}
    </div>
  )
}
