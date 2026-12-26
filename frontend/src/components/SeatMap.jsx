import { useMemo, useState } from 'react'
import { Armchair, BusFront, CircleHelp, TrainFront } from 'lucide-react'

const statusLabel = (seat, currentPassengerId) => {
  const isOccupied = seat.is_occupied ?? Boolean(seat.passenger_id)
  if (seat.is_locked) return 'Locked'
  if (seat.passenger_id === currentPassengerId) {
    return seat.is_exchanged ? 'Your current seat, exchanged' : 'Your current seat'
  }
  if (seat.is_exchanged) return 'Exchanged'
  if (isOccupied) return seat.passenger_name ? `Occupied by ${seat.passenger_name}` : 'Occupied'
  return 'Unassigned'
}

const busColumns = {
  WINDOW_LEFT: 1,
  AISLE_LEFT: 2,
  AISLE_RIGHT: 4,
  WINDOW_RIGHT: 5,
}

const trainGroups = {
  'Lower berth': 'main',
  'Middle berth': 'main',
  'Upper berth': 'main',
  'Side lower berth': 'side',
  'Side upper berth': 'side',
}

function SeatButton({ seat, currentPassengerId, selectedSeatId, preferredSeatTypes, onSelect }) {
  const isCurrent = seat.passenger_id === currentPassengerId
  const isOccupied = seat.is_occupied ?? Boolean(seat.passenger_id)
  const isLocked = Boolean(seat.is_locked)
  const isExchanged = Boolean(seat.is_exchanged)
  const selected = seat.id === selectedSeatId
  const isPreferenceFit = !isOccupied
    && !isLocked
    && preferredSeatTypes.includes(seat.seat_type)
  const label = `Coach ${seat.coach}, seat ${seat.seat_number}, ${seat.seat_type}, ${statusLabel(seat, currentPassengerId)}${isPreferenceFit ? ', preference fit' : ''}`
  return (
    <button
      className={[
        'seat',
        isCurrent ? 'seat-current' : '',
        isOccupied && !isCurrent ? 'seat-occupied' : '',
        isLocked ? 'seat-locked' : '',
        isExchanged ? 'seat-exchanged' : '',
        isPreferenceFit ? 'seat-preference-fit' : '',
        selected ? 'seat-selected' : '',
      ].filter(Boolean).join(' ')}
      key={seat.id}
      type="button"
      aria-pressed={selected}
      aria-label={label}
      title={label}
      onClick={() => onSelect?.(selected ? null : seat)}
    >
      <span className="seat-state-mark" aria-hidden="true" />
      <Armchair className="seat-icon" size={16} strokeWidth={1.8} aria-hidden="true" />
      <span className="seat-number">{seat.seat_number}</span>
      <small className="seat-type-label">{seat.seat_type}</small>
    </button>
  )
}

function BusSeatLayout({ seats, currentPassengerId, selectedSeatId, preferredSeatTypes, onSelect }) {
  const coaches = [...new Set(seats.map((seat) => seat.coach))]
  const rowCount = Math.max(0, ...seats.map((seat) => Math.ceil(seat.seat_number / 4)))
  return (
    <div className="bus-coach-layout">
      <div className="bus-front">
        <span className="bus-direction">FRONT</span>
        <span className="bus-driver"><BusFront size={17} /><span>DRIVER</span></span>
        <span className="bus-direction">COACH {coaches[0] || ''}</span>
      </div>
      <span className="bus-window-rail bus-window-rail-left" aria-hidden="true" />
      <span className="bus-window-rail bus-window-rail-right" aria-hidden="true" />
      <div className="seat-grid" role="group" aria-label={`Bus coach ${coaches[0] || ''} seats`}>
        {seats.map((seat) => (
          <div
            key={seat.id}
            className="bus-seat-position"
            style={{
              gridColumn: busColumns[seat.seat_position] || [1, 2, 4, 5][(seat.seat_number - 1) % 4],
              gridRow: Math.floor((seat.seat_number - 1) / 4) + 1,
            }}
          >
            <SeatButton seat={seat} currentPassengerId={currentPassengerId} selectedSeatId={selectedSeatId} preferredSeatTypes={preferredSeatTypes} onSelect={onSelect} />
          </div>
        ))}
        <div className="bus-aisle" style={{ gridColumn: 3, gridRow: `1 / span ${rowCount}` }} aria-hidden="true"><span>AISLE</span></div>
      </div>
      <div className="bus-rear">REAR · END OF COACH</div>
    </div>
  )
}

function TrainSeatLayout({ seats, currentPassengerId, selectedSeatId, preferredSeatTypes, onSelect }) {
  const coaches = useMemo(() => {
    const groupedCoaches = new Map()
    for (const seat of seats) {
      const coach = groupedCoaches.get(seat.coach) || new Map()
      const index = Math.floor((seat.seat_number - 1) / 5)
      const compartment = coach.get(index) || []
      compartment.push(seat)
      coach.set(index, compartment)
      groupedCoaches.set(seat.coach, coach)
    }
    return [...groupedCoaches.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([coach, groupedCompartments]) => [
        coach,
        [...groupedCompartments.entries()].sort(([left], [right]) => left - right),
      ])
  }, [seats])

  return (
    <div className="train-coach-layout">
      {coaches.map(([coach, compartments]) => (
        <section className="train-coach-section" key={coach} aria-label={`Train coach ${coach}`}>
          <div className="train-coach-end"><TrainFront size={16} /><span>COACH {coach} · FRONT</span></div>
          {compartments.map(([index, berths]) => (
            <section className="berth-compartment" key={index} aria-label={`Coach ${coach}, berth compartment ${index + 1}`}>
              <span className="compartment-label">COMPARTMENT {String(index + 1).padStart(2, '0')}</span>
              <div className="berth-arrangement">
                <div className="berth-stack">
                  {berths.filter((seat) => trainGroups[seat.seat_type] === 'main').sort((a, b) => {
                    const order = { 'Lower berth': 0, 'Middle berth': 1, 'Upper berth': 2 }
                    return order[a.seat_type] - order[b.seat_type]
                  }).map((seat) => <SeatButton key={seat.id} seat={seat} currentPassengerId={currentPassengerId} selectedSeatId={selectedSeatId} preferredSeatTypes={preferredSeatTypes} onSelect={onSelect} />)}
                </div>
                <div className="berth-walkway"><span>WALKWAY</span></div>
                <div className="berth-stack berth-stack-side">
                  {berths.filter((seat) => trainGroups[seat.seat_type] === 'side').sort((a, b) => a.seat_number - b.seat_number).map((seat) => <SeatButton key={seat.id} seat={seat} currentPassengerId={currentPassengerId} selectedSeatId={selectedSeatId} preferredSeatTypes={preferredSeatTypes} onSelect={onSelect} />)}
                </div>
              </div>
            </section>
          ))}
          <div className="train-coach-rear">REAR · END OF COACH</div>
        </section>
      ))}
    </div>
  )
}

export function SeatMap({
  seats,
  currentPassengerId,
  onSelect,
  selectedSeatId,
  transportType = 'Bus',
  coach: currentCoach,
  preferredSeatTypes = [],
}) {
  const [filter, setFilter] = useState('All seat types')
  const [coachFilter, setCoachFilter] = useState(currentCoach || 'All coaches')
  const coaches = useMemo(() => [...new Set(seats.map((seat) => seat.coach))], [seats])
  const seatTypes = useMemo(() => [...new Set(seats.map((seat) => seat.seat_type))], [seats])
  const filteredSeats = useMemo(
    () => seats.filter((seat) =>
      (filter === 'All seat types' || seat.seat_type === filter)
      && (coachFilter === 'All coaches' || seat.coach === coachFilter),
    ),
    [coachFilter, filter, seats],
  )
  const mapIsTrain = transportType === 'Train'

  return (
    <section className="seat-map-card" aria-label={`${transportType} journey seat map`}>
      <div className="seat-map-heading">
        <div>
          <span className="eyebrow">{mapIsTrain ? 'TRAIN BERTHS' : 'BUS SEATS'} · {coachFilter === 'All coaches' ? coaches.join(', ') : coachFilter}</span>
          <h3>Choose a seat to preview</h3>
        </div>
        <div className="seat-map-filters">
          {coaches.length > 1 && (
            <label className="filter-select"><span className="sr-only">Filter seats by coach</span>
              <select value={coachFilter} onChange={(event) => setCoachFilter(event.target.value)}>
                <option>All coaches</option>
                {coaches.map((coach) => <option key={coach}>{coach}</option>)}
              </select>
            </label>
          )}
          <label className="filter-select"><span className="sr-only">Filter seats by type</span>
            <select value={filter} onChange={(event) => setFilter(event.target.value)}>
              <option>All seat types</option>
              {seatTypes.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className={`seat-map ${mapIsTrain ? 'train-seat-map' : ''}`}>
        {mapIsTrain
          ? <TrainSeatLayout seats={filteredSeats} currentPassengerId={currentPassengerId} selectedSeatId={selectedSeatId} preferredSeatTypes={preferredSeatTypes} onSelect={onSelect} />
          : <BusSeatLayout seats={filteredSeats} currentPassengerId={currentPassengerId} selectedSeatId={selectedSeatId} preferredSeatTypes={preferredSeatTypes} onSelect={onSelect} />}
        <div className="seat-map-note"><CircleHelp size={15} /><span>Seat status comes from the database. Preference fit means a seat-type preference only; it is not an exchange match.</span></div>
      </div>
      <div className="seat-legend" aria-label="Seat status legend">
        <span><i className="legend-dot legend-current" />Your seat</span>
        <span><i className="legend-dot legend-occupied" />Occupied</span>
        <span><i className="legend-dot legend-available" />Available</span>
        <span><i className="legend-dot legend-preference" />Preference fit</span>
        <span><i className="legend-dot legend-locked" />Locked</span>
        <span><i className="legend-dot legend-exchanged" />Exchanged</span>
      </div>
    </section>
  )
}
