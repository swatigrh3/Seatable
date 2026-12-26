import { useEffect, useState } from 'react'
import { ArrowLeftRight, CheckCircle2, Clock3, History as HistoryIcon } from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { api, formatTime } from '../services/api'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

export function HistoryPage() {
  const { passengerId, refreshKey, refresh } = usePassenger()
  const [history, setHistory] = useState([])
  const [activity, setActivity] = useState([])
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const requestKey = `${passengerId}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!passengerId) return undefined
    Promise.all([api.history(passengerId), api.activity(passengerId)])
      .then(([items, events]) => { if (live) { setHistory(items); setActivity(events); setError('') } })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedKey(requestKey) })
    return () => { live = false }
  }, [passengerId, refreshKey, requestKey])
  const loading = loadedKey !== requestKey

  return (
    <div>
      <PageHeader eyebrow="YOUR ACTIVITY" title="Every exchange, accounted for." description="A clear record of request and seat activity for your sample passenger." />
      {loading ? <LoadingState label="Loading exchange history…" /> : error ? <ErrorState message={error} onRetry={refresh} /> : (
        <>
          <p className="eyebrow history-section-label">REQUEST HISTORY</p>
          {history.length ? <section className="history-list">{history.map((item) => <article className="history-item" key={item.request_id}><span className={`history-status-icon ${item.status === 'completed' ? 'history-complete' : ''}`}>{item.status === 'completed' ? <CheckCircle2 size={17} /> : <Clock3 size={17} />}</span><div className="history-item-content"><div className="history-item-head"><strong>{item.sender_name} and {item.receiver_name}</strong><span className={`request-status status-${item.status}`}>{item.status}</span></div><p><ArrowLeftRight size={14} /> Seat {item.offered_seat_number} ↔ Seat {item.requested_seat_number} · {item.journey_number}</p><small>Reference {item.request_id.slice(0, 8).toUpperCase()} · Updated {formatTime(item.updated_at)}</small></div></article>)}</section> : <section className="history-empty-card"><EmptyState icon={HistoryIcon} title="No exchange requests yet"><span>Requests will be listed here after they are recorded by the exchange service.</span></EmptyState></section>}
          <p className="eyebrow history-section-label">ACTIVITY TIMELINE</p>
          {activity.length ? <section className="history-list">{activity.map((item) => <article className="history-item" key={item.id}><span className="history-status-icon"><Clock3 size={16} /></span><div className="history-item-content"><div className="history-item-head"><strong>{item.action.replaceAll('_', ' ')}</strong><small>{formatTime(item.timestamp)}</small></div><p>{item.details}</p><small>{item.sender_name} and {item.receiver_name} · Seats {item.offered_seat_number} ↔ {item.requested_seat_number} · {item.journey_number}</small></div></article>)}</section> : <p className="history-no-activity">No activity has been recorded yet.</p>}
        </>
      )}
      <div className="history-integrity"><CheckCircle2 size={16} /><span>History is read directly from persisted request records. No sample activity is fabricated.</span></div>
    </div>
  )
}
