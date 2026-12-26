import { useNavigate } from 'react-router-dom'
import { Armchair, ArrowRight, BusFront, CalendarDays, TrainFront } from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { formatDate } from '../services/api'
import { EmptyState, LoadingState, PageHeader } from '../components/PageHeader'

export function MyJourneysPage() {
  const { passengers, passengerLoadComplete, setPassengerId } = usePassenger()
  const navigate = useNavigate()

  if (!passengerLoadComplete) {
    return <><PageHeader eyebrow="YOUR TRAVEL" title="My journeys" description="Your saved passenger journeys and seat assignments." /><LoadingState label="Loading your journeys…" /></>
  }

  return (
    <div>
      <PageHeader
        eyebrow="YOUR TRAVEL"
        title="My journeys."
        description="Journeys are listed from the passenger profiles saved to your account."
        action={<button className="button button-primary" onClick={() => navigate('/onboarding')}>Add a passenger</button>}
      />
      {passengers.length ? (
        <div className="journey-card-list">
          {passengers.map((passenger) => {
            const TransportIcon = passenger.transport_type === 'Train' ? TrainFront : BusFront
            return (
              <article className="journey-account-card" key={passenger.id}>
                <div className="journey-account-heading">
                  <span className="journey-account-icon"><TransportIcon size={18} /></span>
                  <div>
                    <p className="eyebrow">{passenger.transport_type} JOURNEY</p>
                    <h2>{passenger.journey_number}</h2>
                  </div>
                  <span className="journey-account-date"><CalendarDays size={14} />{formatDate(passenger.travel_date)}</span>
                </div>
                <p className="journey-account-route">{passenger.boarding_station} <ArrowRight size={15} /> {passenger.destination_station}</p>
                <div className="journey-account-details">
                  <div><span>PASSENGER</span><strong>{passenger.name}</strong></div>
                  <div><span>COACH & SEAT</span><strong>{passenger.coach} · {passenger.seat_number} · {passenger.seat_type}</strong></div>
                  <div><span>PREFERENCE</span><strong><Armchair size={13} />{passenger.primary_preference || 'Not set'}</strong></div>
                </div>
                <div className="journey-account-actions">
                  <button className="button button-secondary" onClick={() => { setPassengerId(passenger.id); navigate('/seats') }}>Explore seat map</button>
                  <button className="button button-secondary" onClick={() => { setPassengerId(passenger.id); navigate('/profile') }}>View profile</button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <section className="request-empty-card">
          <EmptyState icon={TrainFront} title="No journeys saved yet">
            <span>Add a passenger with a journey and assigned seat to see it here.</span>
          </EmptyState>
          <div className="dialog-actions"><button className="button button-primary" onClick={() => navigate('/onboarding')}>Add your first passenger</button></div>
        </section>
      )}
    </div>
  )
}
