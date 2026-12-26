import { useEffect, useState } from 'react'
import { Armchair, CheckCircle2, UserRound } from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { api } from '../services/api'
import { ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

const seatPreferences = [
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

export function ProfilePage() {
  const { activePassenger, account, demoMode, refresh } = usePassenger()
  const [primary, setPrimary] = useState('')
  const [secondary, setSecondary] = useState('')
  const [accessibility, setAccessibility] = useState('')
  const [willing, setWilling] = useState(false)
  const [loadedPassengerId, setLoadedPassengerId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let live = true
    if (!activePassenger) return undefined
    api.passenger(activePassenger.id)
      .then((passenger) => {
        if (!live) return
        setPrimary(passenger.primary_preference || 'Window')
        setSecondary(passenger.secondary_preference || '')
        setAccessibility(passenger.accessibility_preference || '')
        setWilling(Boolean(passenger.willing_to_exchange))
        setError('')
      })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedPassengerId(activePassenger.id) })
    return () => { live = false }
  }, [activePassenger])
  const loading = loadedPassengerId !== activePassenger?.id

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setSaved(false)
    setError('')
    try {
      await api.updatePreferences(activePassenger.id, {
        primary_preference: primary,
        secondary_preference: secondary || null,
        accessibility_preference: accessibility || null,
        willing_to_exchange: willing,
      })
      setSaved(true)
      refresh()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <PageHeader eyebrow={demoMode ? 'SAMPLE PASSENGER PROFILE' : 'PASSENGER PROFILE'} title="Make this journey yours." description={demoMode ? 'This sample profile is shared through SQLite; each browser tab keeps its own passenger selection.' : 'Manage this passenger profile and seat preferences saved to your account.'} />
      {loading ? <LoadingState label="Loading persisted passenger profile…" /> : error ? <ErrorState message={error} onRetry={refresh} /> : (
        <div className="profile-page-grid">
          <section className="profile-summary-card">
            <span className="profile-large-avatar">{activePassenger?.sample_identifier}</span>
            <p className="eyebrow">{demoMode ? 'DEMO PASSENGER' : 'PASSENGER PROFILE'}</p>
            <h2>{activePassenger?.name}</h2>
            <div className="profile-summary-row"><span>Sample ID</span><strong>{activePassenger?.sample_identifier}</strong></div>
            <div className="profile-summary-row"><span>Journey</span><strong>{activePassenger?.journey_number} · {activePassenger?.transport_type}</strong></div>
            <div className="profile-summary-row"><span>Current seat</span><strong>{activePassenger?.coach} · {activePassenger?.seat_number} · {activePassenger?.seat_type}</strong></div>
            <p className="profile-demo-note"><UserRound size={14} /> {demoMode ? 'Passenger switching is for demonstration only.' : `Owned by ${account.full_name} · ${account.email}`}</p>
          </section>
          <form className="profile-preferences-card" onSubmit={save}>
            <div className="wizard-panel-heading"><span className="wizard-panel-icon"><Armchair size={18} /></span><div><p className="eyebrow">YOUR COMFORT</p><h2>Seat preferences</h2></div></div>
            <label className="form-field"><span>First choice</span><select value={primary} onChange={(event) => { setPrimary(event.target.value); if (event.target.value === secondary) setSecondary('') }}>{seatPreferences.map((choice) => <option key={choice}>{choice}</option>)}</select></label>
            <label className="form-field"><span>Second choice <em>OPTIONAL</em></span><select value={secondary} onChange={(event) => setSecondary(event.target.value)}><option value="">No second choice</option>{seatPreferences.filter((choice) => choice !== primary).map((choice) => <option key={choice}>{choice}</option>)}</select></label>
            <label className="form-field"><span>Accessibility seat preference <em>OPTIONAL</em></span><select value={accessibility} onChange={(event) => setAccessibility(event.target.value)}><option value="">No additional preference</option>{accessibilityPreferences.map((choice) => <option key={choice}>{choice}</option>)}</select><small>Seat location only; no medical information is requested.</small></label>
            <label className="exchange-consent"><input type="checkbox" checked={willing} onChange={(event) => setWilling(event.target.checked)} /><span><strong>I’m open to exchanging seats</strong><small>You can change this at any time.</small></span></label>
            {error && <div className="inline-error" role="alert">{error}</div>}
            {saved && <p className="saved-message" role="status"><CheckCircle2 size={15} /> Preferences saved to your sample profile.</p>}
            <div className="profile-save-row"><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save preferences'}</button></div>
          </form>
        </div>
      )}
    </div>
  )
}
