import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Armchair, BusFront, Check, TrainFront } from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { api, formatDate } from '../services/api'
import { SeatMap } from '../components/SeatMap'
import { ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

const preferences = [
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
const accessibilityPreferences = ['Front', 'Lower berth', 'Side lower berth']

export function OnboardingPage() {
  const { activatePassenger } = usePassenger()
  const navigate = useNavigate()
  const [journeys, setJourneys] = useState([])
  const [journeyId, setJourneyId] = useState('')
  const [stops, setStops] = useState([])
  const [seats, setSeats] = useState([])
  const [step, setStep] = useState(1)
  const [name, setName] = useState('')
  const [sampleIdentifier, setSampleIdentifier] = useState(() => `SAMPLE-${Math.random().toString(36).slice(2, 8).toUpperCase()}`)
  const [boardingStopId, setBoardingStopId] = useState('')
  const [destinationStopId, setDestinationStopId] = useState('')
  const [selectedSeat, setSelectedSeat] = useState(null)
  const [primaryPreference, setPrimaryPreference] = useState('Window')
  const [secondaryPreference, setSecondaryPreference] = useState('')
  const [accessibilityPreference, setAccessibilityPreference] = useState('')
  const [willingToExchange, setWillingToExchange] = useState(true)
  const [loadingJourneys, setLoadingJourneys] = useState(true)
  const [loadedJourneyId, setLoadedJourneyId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [journeyError, setJourneyError] = useState('')

  useEffect(() => {
    let live = true
    api.journeys()
      .then((items) => {
        if (!live) return
        setJourneys(items)
        setJourneyId(items[0]?.id || '')
      })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadingJourneys(false) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    let live = true
    if (!journeyId) return undefined
    Promise.all([api.stops(journeyId), api.seats(journeyId)])
      .then(([journeyStops, journeySeats]) => {
        if (!live) return
        setStops(journeyStops)
        setSeats(journeySeats)
        setSelectedSeat(null)
        setBoardingStopId(journeyStops[0]?.id || '')
        setDestinationStopId(journeyStops.at(-1)?.id || '')
      })
      .catch((cause) => { if (live) setJourneyError(cause.message) })
      .finally(() => { if (live) setLoadedJourneyId(journeyId) })
    return () => { live = false }
  }, [journeyId])
  const loadingJourney = Boolean(journeyId) && loadedJourneyId !== journeyId

  const journey = journeys.find((item) => item.id === journeyId)
  const boardingStop = stops.find((stop) => stop.id === boardingStopId)
  const destinationStop = stops.find((stop) => stop.id === destinationStopId)
  const routeValid = Boolean(boardingStop && destinationStop && boardingStop.stop_order < destinationStop.stop_order)
  const selectedSeatIsAvailable = Boolean(
    selectedSeat
    && !(selectedSeat.is_occupied ?? Boolean(selectedSeat.passenger_id))
    && !selectedSeat.is_locked,
  )
  const stepOneValid = Boolean(name.trim() && sampleIdentifier.trim() && journeyId && routeValid)
  const canContinue = step === 1 ? stepOneValid : step === 2 ? selectedSeatIsAvailable : true
  const progress = useMemo(() => [1, 2, 3], [])

  function selectJourney(id) {
    setJourneyId(id)
    setJourneyError('')
  }

  function continueStep() {
    setError('')
    if (step === 1 && !stepOneValid) {
      setError(!name.trim() ? 'Enter a passenger name.' : !sampleIdentifier.trim() ? 'Enter a passenger reference.' : !routeValid ? 'Choose a boarding point before your destination.' : 'Choose a journey.')
      return
    }
    if (step === 2 && !selectedSeatIsAvailable) {
      setError('Choose an unassigned seat from the live seat map.')
      return
    }
    setStep((current) => Math.min(current + 1, 3))
  }

  async function submitRegistration(event) {
    event.preventDefault()
    setError('')
    if (!selectedSeatIsAvailable || !routeValid) {
      setError('Your selected seat or route is no longer available. Review the current journey before submitting.')
      return
    }
    setSubmitting(true)
    try {
      const result = await api.registerPassenger({
        sample_identifier: sampleIdentifier,
        name,
        journey_id: journeyId,
        seat_id: selectedSeat.id,
        boarding_stop_id: boardingStopId,
        destination_stop_id: destinationStopId,
        primary_preference: primaryPreference,
        secondary_preference: secondaryPreference || null,
        accessibility_preference: accessibilityPreference || null,
        willing_to_exchange: willingToExchange,
      })
      await activatePassenger(result.id)
      navigate('/')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loadingJourneys) return <><PageHeader eyebrow="PASSENGER SETUP" title="Join a journey." description="Add your passenger details, seat assignment and preferences." /><LoadingState label="Loading available journeys…" /></>
  if (error && !journeys.length) return <><PageHeader eyebrow="PASSENGER SETUP" title="Join a journey." description="Add your passenger details, seat assignment and preferences." /><ErrorState message={error} /></>

  return (
    <div className="onboarding-page">
      <PageHeader eyebrow="PASSENGER SETUP" title="Join a journey." description="Add your passenger details, seat assignment and preferences." />
      <div className="wizard-progress" aria-label={`Step ${step} of 3`}>
        {progress.map((number) => (
          <div className={`wizard-step ${step === number ? 'wizard-step-active' : ''} ${step > number ? 'wizard-step-done' : ''}`} key={number}>
            <span>{step > number ? <Check size={14} /> : number}</span>
            <div><strong>{['Journey details', 'Choose a seat', 'Preferences'][number - 1]}</strong><small>STEP 0{number}</small></div>
          </div>
        ))}
      </div>
      {error && <div className="inline-error" role="alert">{error}</div>}

      <form className="wizard-panel" onSubmit={submitRegistration}>
        {step === 1 && (
          <section aria-labelledby="journey-step-title">
            <div className="wizard-panel-heading"><span className="wizard-panel-icon">{journey?.transport_type === 'Train' ? <TrainFront size={19} /> : <BusFront size={19} />}</span><div><p className="eyebrow">YOUR TRIP</p><h2 id="journey-step-title">Where are you headed?</h2></div></div>
            <div className="form-grid">
              <label className="form-field"><span>Passenger name</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} autoComplete="off" placeholder="Passenger name" required /></label>
              <label className="form-field"><span>Passenger reference</span><input value={sampleIdentifier} onChange={(event) => setSampleIdentifier(event.target.value)} maxLength={40} autoComplete="off" required /><small>A reference unique to this passenger.</small></label>
              <label className="form-field"><span>Transport type</span><select value={journey?.transport_type || ''} onChange={(event) => selectJourney(journeys.find((item) => item.transport_type === event.target.value)?.id || '')}><option value="" disabled>Select transport</option>{[...new Set(journeys.map((item) => item.transport_type))].map((type) => <option key={type}>{type}</option>)}</select></label>
              <label className="form-field"><span>Journey and date</span><select value={journeyId} onChange={(event) => selectJourney(event.target.value)} required>{journeys.filter((item) => item.transport_type === journey?.transport_type).map((item) => <option key={item.id} value={item.id}>{item.journey_number} · {formatDate(item.travel_date)}</option>)}</select></label>
              <label className="form-field"><span>Boarding point</span><select value={boardingStopId} onChange={(event) => setBoardingStopId(event.target.value)} required>{stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.station_name}</option>)}</select></label>
              <label className="form-field"><span>Destination</span><select value={destinationStopId} onChange={(event) => setDestinationStopId(event.target.value)} required>{stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.station_name}</option>)}</select>{!routeValid && <small className="field-error">Destination must occur after boarding.</small>}</label>
            </div>
            {journeyError && <p className="field-error" role="alert">{journeyError}</p>}
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="seat-step-title">
            <div className="wizard-panel-heading"><span className="wizard-panel-icon"><Armchair size={19} /></span><div><p className="eyebrow">YOUR ASSIGNMENT</p><h2 id="seat-step-title">Choose your current seat.</h2></div></div>
            {loadingJourney ? <LoadingState label="Checking seat availability…" /> : journeyError ? <ErrorState message={journeyError} /> : (
              <>
                <div className="journey-strip"><span className="journey-strip-icon">{journey?.transport_type === 'Train' ? <TrainFront size={18} /> : <BusFront size={18} />}</span><div><strong>{journey?.journey_number} · {boardingStop?.station_name} to {destinationStop?.station_name}</strong><span>{formatDate(journey?.travel_date)} · {journey?.transport_type}</span></div></div>
                <SeatMap
                  seats={seats}
                  currentPassengerId=""
                  selectedSeatId={selectedSeat?.id}
                  onSelect={(seat) => {
                    setSelectedSeat(
                      seat && !(seat.is_occupied ?? Boolean(seat.passenger_id)) && !seat.is_locked
                        ? seat
                        : null,
                    )
                    setError('')
                  }}
                  transportType={journey?.transport_type}
                />
                {selectedSeat && <p className={`seat-selection-status ${selectedSeatIsAvailable ? '' : 'field-error'}`} role="status">Seat {selectedSeat.seat_number}, {selectedSeat.seat_type} · {selectedSeat.coach}{selectedSeatIsAvailable ? ' · available' : ' · unavailable — choose a free seat'}</p>}
              </>
            )}
          </section>
        )}

        {step === 3 && (
          <section aria-labelledby="preferences-step-title">
            <div className="wizard-panel-heading"><span className="wizard-panel-icon"><Armchair size={19} /></span><div><p className="eyebrow">YOUR COMFORT</p><h2 id="preferences-step-title">What seat feels right?</h2></div></div>
            <div className="form-grid">
              <label className="form-field"><span>First choice</span><select value={primaryPreference} onChange={(event) => { setPrimaryPreference(event.target.value); if (event.target.value === secondaryPreference) setSecondaryPreference('') }}>{preferences.map((choice) => <option key={choice}>{choice}</option>)}</select></label>
              <label className="form-field"><span>Second choice <em>OPTIONAL</em></span><select value={secondaryPreference} onChange={(event) => setSecondaryPreference(event.target.value)}><option value="">No second choice</option>{preferences.filter((choice) => choice !== primaryPreference).map((choice) => <option key={choice}>{choice}</option>)}</select></label>
              <label className="form-field"><span>Accessibility seat preference <em>OPTIONAL</em></span><select value={accessibilityPreference} onChange={(event) => setAccessibilityPreference(event.target.value)}><option value="">No additional preference</option>{accessibilityPreferences.map((choice) => <option key={choice}>{choice}</option>)}</select><small>Seat location only; no medical information is requested.</small></label>
            </div>
            <label className="exchange-consent"><input type="checkbox" checked={willingToExchange} onChange={(event) => setWillingToExchange(event.target.checked)} /><span><strong>I’m open to exchanging seats</strong><small>You can update this preference later. No medical or sensitive details are requested.</small></span></label>
            <div className="onboarding-review">
              <p className="eyebrow">REVIEW SAMPLE JOURNEY</p>
              <div><span>Passenger</span><strong>{name || '—'} · {sampleIdentifier || '—'}</strong></div>
              <div><span>Journey</span><strong>{journey?.transport_type} {journey?.journey_number} · {formatDate(journey?.travel_date)}</strong></div>
              <div><span>Route</span><strong>{boardingStop?.station_name} → {destinationStop?.station_name}</strong></div>
              <div><span>Current seat</span><strong>{selectedSeat?.coach} · {selectedSeat?.seat_number} · {selectedSeat?.seat_type}</strong></div>
              <div><span>Preferences</span><strong>{[primaryPreference, secondaryPreference, accessibilityPreference].filter(Boolean).join(', ')}</strong></div>
            </div>
          </section>
        )}
        <div className="wizard-actions">
          {step > 1 ? <button type="button" className="button button-secondary" onClick={() => { setError(''); setStep((current) => current - 1) }}><ArrowLeft size={15} />Back</button> : <span />}
          {step < 3 ? <button type="button" className="button button-primary" disabled={!canContinue || loadingJourney} onClick={continueStep}>Continue <ArrowRight size={15} /></button> : <button type="submit" className="button button-primary" disabled={submitting || !selectedSeatIsAvailable}>{submitting ? 'Saving passenger…' : 'Add passenger'} <ArrowRight size={15} /></button>}
        </div>
      </form>
      <p className="onboarding-privacy"><span aria-hidden="true">ⓘ</span> Seat availability is validated against current journey data when you submit.</p>
    </div>
  )
}
