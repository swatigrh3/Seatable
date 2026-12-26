import { useEffect, useMemo, useState } from 'react'
import {
  Armchair,
  ArrowLeftRight,
  Check,
  Clock3,
  Inbox,
  LockKeyhole,
  Send,
  Sparkles,
  X,
} from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { api, formatDate, formatTime } from '../services/api'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

const tabs = ['Matches', 'Incoming', 'Outgoing', 'Accepted', 'History']
const historicalStatuses = ['rejected', 'completed', 'cancelled', 'expired']

function ExchangeCard({ request, passengerId, working, onAction }) {
  const incoming = request.receiver_id === passengerId
  const canAccept = incoming && request.status === 'pending'
  const canReject = canAccept
  const canCancel = ['pending', 'accepted'].includes(request.status)
  const canConfirm = !incoming && request.status === 'accepted'

  return (
    <article className="exchange-request-card">
      <div className="exchange-request-heading">
        <div className="exchange-request-icon"><ArrowLeftRight size={17} /></div>
        <div className="exchange-request-title">
          <strong>{incoming ? `${request.sender_name} requested your seat` : `Request to ${request.receiver_name}`}</strong>
          <span>{request.transport_type} {request.journey_number} · {formatDate(request.travel_date)}</span>
        </div>
        <span className={`request-status status-${request.status}`}>{request.status}</span>
      </div>
      <div className="exchange-visual" aria-label="Original and proposed seat assignments">
        <div className="exchange-state">
          <span>BEFORE</span>
          <strong>{request.sender_name} · {request.offered_coach} {request.offered_seat_number}</strong>
          <strong>{request.receiver_name} · {request.requested_coach} {request.requested_seat_number}</strong>
        </div>
        <ArrowLeftRight size={18} aria-hidden="true" />
        <div className="exchange-state exchange-state-proposed">
          <span>AFTER CONFIRMATION</span>
          <strong>{request.sender_name} · {request.requested_coach} {request.requested_seat_number}</strong>
          <strong>{request.receiver_name} · {request.offered_coach} {request.offered_seat_number}</strong>
        </div>
      </div>
      {request.status === 'accepted' && (
        <div className="exchange-lock-state" role="status">
          <LockKeyhole size={15} />
          <span>Seat {request.offered_seat_number}: {request.offered_is_locked ? 'locked' : 'not locked'} · Seat {request.requested_seat_number}: {request.requested_is_locked ? 'locked' : 'not locked'}</span>
        </div>
      )}
      {request.rejection_reason && <p className="request-reason"><strong>Update:</strong> {request.rejection_reason}</p>}
      {request.status === 'accepted' && (
        <p className="exchange-policy-note">
          Both assignments stay unchanged until {request.sender_name} confirms. Either passenger can cancel first.
        </p>
      )}
      <div className="exchange-request-footer">
        <span><Clock3 size={13} /> {formatTime(request.created_at)}</span>
        <div className="exchange-request-actions">
          {canAccept && <button className="button button-primary" onClick={() => onAction(request, 'accept')} disabled={working}><Check size={14} />{working ? 'Accepting…' : 'Accept & lock seats'}</button>}
          {canReject && <button className="button button-secondary" onClick={() => onAction(request, 'reject')} disabled={working}><X size={14} />Reject</button>}
          {canConfirm && <button className="button button-primary" onClick={() => onAction(request, 'confirm')} disabled={working}><Check size={14} />{working ? 'Confirming…' : 'Confirm exchange'}</button>}
          {request.status === 'accepted' && incoming && <span className="exchange-waiting-label">Waiting for sender confirmation</span>}
          {canCancel && <button className="button button-secondary" onClick={() => onAction(request, 'cancel')} disabled={working}>{working ? 'Cancelling…' : 'Cancel exchange'}</button>}
        </div>
      </div>
    </article>
  )
}

function ConfirmationDialog({ request, busy, onClose, onConfirm }) {
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={busy ? undefined : onClose}>
      <section className="dialog-card exchange-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="exchange-confirm-title" onMouseDown={(event) => event.stopPropagation()}>
        <span className="exchange-confirm-icon"><ArrowLeftRight size={19} /></span>
        <p className="eyebrow">FINAL CONFIRMATION</p>
        <h2 id="exchange-confirm-title">Exchange these seats?</h2>
        <p>This permanently updates both passengers’ assignments and digital tickets. This action cannot be cancelled afterward.</p>
        <div className="exchange-visual" aria-label="Seat assignments before and after final confirmation">
          <div className="exchange-state">
            <span>BEFORE</span>
            <strong>{request.sender_name} · {request.offered_coach} {request.offered_seat_number}</strong>
            <strong>{request.receiver_name} · {request.requested_coach} {request.requested_seat_number}</strong>
          </div>
          <ArrowLeftRight size={18} aria-hidden="true" />
          <div className="exchange-state exchange-state-proposed">
            <span>AFTER</span>
            <strong>{request.sender_name} · {request.requested_coach} {request.requested_seat_number}</strong>
            <strong>{request.receiver_name} · {request.offered_coach} {request.offered_seat_number}</strong>
          </div>
        </div>
        <div className="dialog-actions">
          <button className="button button-secondary" onClick={onClose} disabled={busy}>Keep current seats</button>
          <button className="button button-primary" onClick={onConfirm} disabled={busy}>{busy ? 'Confirming…' : 'Confirm seat exchange'}</button>
        </div>
      </section>
    </div>
  )
}

export function SeatExchangePage({ initialTab = 'Matches' }) {
  const { activePassenger, passengerId, refreshKey, refresh } = usePassenger()
  const [matches, setMatches] = useState([])
  const [requests, setRequests] = useState([])
  const [activeTab, setActiveTab] = useState(initialTab)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [workingId, setWorkingId] = useState('')
  const [confirmationRequest, setConfirmationRequest] = useState(null)
  const dataKey = `${passengerId}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!passengerId) return undefined
    Promise.all([api.matches(passengerId), api.requests(passengerId)])
      .then(([availableMatches, passengerRequests]) => {
        if (!live) return
        setMatches(Array.isArray(availableMatches) ? availableMatches : availableMatches.matches || [])
        setRequests(passengerRequests)
        setError('')
      })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedKey(dataKey) })
    return () => { live = false }
  }, [passengerId, refreshKey, dataKey])

  const loading = loadedKey !== dataKey
  const visibleRequests = useMemo(() => requests.filter((request) => {
    if (activeTab === 'Incoming') return request.receiver_id === passengerId && request.status === 'pending'
    if (activeTab === 'Outgoing') return request.sender_id === passengerId && request.status === 'pending'
    if (activeTab === 'Accepted') return request.status === 'accepted'
    return historicalStatuses.includes(request.status)
  }), [requests, activeTab, passengerId])

  const counts = {
    Matches: matches.length,
    Incoming: requests.filter((request) => request.receiver_id === passengerId && request.status === 'pending').length,
    Outgoing: requests.filter((request) => request.sender_id === passengerId && request.status === 'pending').length,
    Accepted: requests.filter((request) => request.status === 'accepted').length,
    History: requests.filter((request) => historicalStatuses.includes(request.status)).length,
  }

  async function createRequest(match) {
    setWorkingId(match.seat_id)
    setError('')
    setNotice('')
    try {
      await api.createRequest({
        journey_id: match.journey_id,
        sender_id: passengerId,
        receiver_id: match.passenger_id,
        requested_seat_id: match.seat_id,
      })
      setNotice(`Your request for seat ${match.seat_number} was sent. The current assignments have not changed.`)
      setActiveTab('Outgoing')
      refresh()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setWorkingId('')
    }
  }

  async function runAction(request, action) {
    if (action === 'confirm') {
      setConfirmationRequest(request)
      return
    }
    setWorkingId(request.id)
    setError('')
    setNotice('')
    try {
      if (action === 'accept') await api.acceptRequest(request.id, passengerId)
      if (action === 'reject') await api.rejectRequest(request.id, passengerId)
      if (action === 'cancel') await api.cancelRequest(request.id, passengerId)
      if (action === 'confirm') await api.confirmRequest(request.id, passengerId)
      setNotice({
        accept: 'Request accepted. Both seats and passengers are locked until confirmation or cancellation.',
        reject: 'Request declined. The sender has been notified.',
        cancel: 'Exchange cancelled. Both original seat assignments are preserved and the locks are released.',
        confirm: 'Exchange confirmed. Both passenger tickets now show the new seats.',
      }[action])
      if (action === 'accept') setActiveTab('Accepted')
      if (action === 'reject' || action === 'cancel') setActiveTab('History')
      refresh()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setWorkingId('')
    }
  }

  async function confirmExchange() {
    if (!confirmationRequest) return
    const request = confirmationRequest
    setWorkingId(request.id)
    setError('')
    setNotice('')
    try {
      await api.confirmRequest(request.id, passengerId)
      setNotice('Exchange confirmed. Both passenger tickets now show the new seats.')
      setConfirmationRequest(null)
      setActiveTab('History')
      refresh()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setWorkingId('')
    }
  }

  function countFor(tab) {
    return counts[tab] || 0
  }

  return (
    <div className="seat-exchange-page">
      <PageHeader
        eyebrow="SEAT EXCHANGE"
        title="A better seat, by agreement."
        description="Find a mutually compatible passenger. Both seats stay unchanged until the requester confirms."
        action={<span className="exchange-live-badge"><span />LIVE JOURNEY DATA</span>}
      />
      {activePassenger && (
        <section className="exchange-current-seat">
          <span className="exchange-current-icon"><Armchair size={18} /></span>
          <div><small>YOUR CURRENT ASSIGNMENT</small><strong>{activePassenger.transport_type} {activePassenger.journey_number} · {activePassenger.coach} {activePassenger.seat_number}</strong></div>
          <span className="exchange-current-seat-type">{activePassenger.seat_type}</span>
        </section>
      )}
      {notice && <div className="exchange-notice" role="status"><Check size={16} />{notice}</div>}
      {error && <div className="inline-error" role="alert"><span>{error}</span><button className="text-button" onClick={() => setError('')}>Dismiss</button></div>}
      <div className="tabs exchange-tabs" role="tablist" aria-label="Seat exchange sections">
        {tabs.map((tab) => (
          <button key={tab} role="tab" aria-selected={activeTab === tab} className={`tab ${activeTab === tab ? 'tab-active' : ''}`} onClick={() => setActiveTab(tab)}>
            {tab}<span>{countFor(tab)}</span>
          </button>
        ))}
      </div>
      {loading ? <LoadingState label="Loading matches and persisted requests…" /> : error ? <ErrorState message={error} onRetry={refresh} /> : activeTab === 'Matches' ? (
        matches.length ? (
          <div className="exchange-match-grid">
            {matches.map((match) => (
              <article className="exchange-match-card" key={`${match.journey_id}:${match.passenger_id}:${match.seat_id}`}>
                <div className="exchange-match-topline"><span className="exchange-match-icon"><Sparkles size={17} /></span><span className="exchange-score">{match.compatibility}% FIT</span></div>
                <h2>{match.passenger_name || match.name}</h2>
                <p className="exchange-match-journey">{match.transport_type} {match.journey_number} · {formatDate(match.travel_date)}</p>
                <div className="exchange-match-seat"><Armchair size={16} /><strong>{match.coach} · Seat {match.seat_number}</strong><span>{match.seat_type}</span></div>
                <ul className="exchange-match-reasons">{(match.reasons || []).map((reason) => <li key={reason}>{reason}</li>)}</ul>
                <button className="button button-primary exchange-request-button" onClick={() => createRequest(match)} disabled={workingId === match.seat_id}>
                  <Send size={14} />{workingId === match.seat_id ? 'Sending request…' : 'Request this seat'}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <section className="request-empty-card"><EmptyState icon={Sparkles} title="No eligible seat matches yet"><span>Matches use current assignments, journey segments, consent, preferences, and live seat locks. Update your preferences or check back when a compatible passenger is available.</span></EmptyState></section>
        )
      ) : visibleRequests.length ? (
        <div className="exchange-request-list">
          {visibleRequests.map((request) => (
            <ExchangeCard
              key={request.id}
              request={request}
              passengerId={passengerId}
              working={workingId === request.id}
              onAction={runAction}
            />
          ))}
        </div>
      ) : (
        <section className="request-empty-card">
          <EmptyState icon={activeTab === 'Incoming' ? Inbox : activeTab === 'Outgoing' ? Send : Clock3} title={`No ${activeTab.toLowerCase()} yet`}>
            <span>{activeTab === 'Incoming' ? 'Requests from compatible passengers appear here.' : activeTab === 'Outgoing' ? 'Requests you send will appear here with live status.' : activeTab === 'Accepted' ? 'Accepted exchanges and their active seat locks will appear here.' : 'Completed and closed exchanges will be recorded here.'}</span>
          </EmptyState>
        </section>
      )}
      {confirmationRequest && (
        <ConfirmationDialog
          request={confirmationRequest}
          busy={workingId === confirmationRequest.id}
          onClose={() => setConfirmationRequest(null)}
          onConfirm={confirmExchange}
        />
      )}
    </div>
  )
}
