import { useEffect, useState } from 'react'
import { Bell, Check, CheckCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { usePassenger } from '../context/PassengerContext'
import { api } from '../services/api'
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/PageHeader'

export function NotificationsPage() {
  const { passengerId, passengers, passengerLoadComplete, refreshKey, refresh } = usePassenger()
  const [notifications, setNotifications] = useState([])
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState('')
  const requestKey = `${passengerId}:${refreshKey}`

  useEffect(() => {
    let live = true
    if (!passengerLoadComplete || !passengerId || !passengers.some((passenger) => passenger.id === passengerId)) return undefined
    api.notifications(passengerId)
      .then((items) => {
        if (!live) return
        setNotifications(items)
        setError('')
      })
      .catch((cause) => { if (live) setError(cause.message) })
      .finally(() => { if (live) setLoadedKey(requestKey) })
    return () => { live = false }
  }, [passengerId, passengerLoadComplete, passengers, refreshKey, requestKey])

  const loading = !passengerLoadComplete || (passengers.length > 0 && loadedKey !== requestKey)
  const unreadCount = notifications.filter((item) => !item.is_read).length

  async function markRead(notificationId) {
    setWorking(notificationId)
    setError('')
    try {
      await api.markNotificationRead(notificationId)
      setNotifications((items) => items.map((item) => item.id === notificationId ? { ...item, is_read: 1 } : item))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setWorking('')
    }
  }

  async function markAllRead() {
    if (!passengerId) return
    setWorking('all')
    setError('')
    try {
      await api.markAllNotificationsRead(passengerId)
      setNotifications((items) => items.map((item) => ({ ...item, is_read: 1 })))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setWorking('')
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="YOUR UPDATES"
        title="Notifications."
        description="Read updates tied to your saved passenger profile."
        action={unreadCount > 0 && <button className="button button-secondary" onClick={markAllRead} disabled={working !== ''}><CheckCheck size={15} />Mark all as read</button>}
      />
      {loading ? <LoadingState label="Loading notifications…" /> : error ? <ErrorState message={error} onRetry={refresh} /> : !passengers.length ? (
        <section className="request-empty-card">
          <EmptyState icon={Bell} title="Add a passenger to receive updates">
            <span>Request and journey activity will appear here when recorded for a passenger in your account.</span>
          </EmptyState>
          <div className="dialog-actions"><Link className="button button-primary" to="/onboarding">Add a passenger</Link></div>
        </section>
      ) : notifications.length ? (
        <section className="notifications-page-list" aria-label="Notifications">
          {notifications.map((item) => (
            <article className={`notifications-page-item ${item.is_read ? '' : 'notifications-page-unread'}`} key={item.id}>
              <span className="notification-bullet" />
              <div className="notifications-page-copy">
                <p>{item.message}</p>
                <small>{new Date(item.created_at).toLocaleString()}</small>
              </div>
              {item.is_read
                ? <span className="notification-read-label"><Check size={14} />Read</span>
                : <button className="button button-secondary" onClick={() => markRead(item.id)} disabled={working !== ''}><Check size={14} />Mark as read</button>}
            </article>
          ))}
        </section>
      ) : (
        <section className="request-empty-card">
          <EmptyState icon={Bell} title="You’re all caught up">
            <span>New notifications appear here after real passenger or exchange activity.</span>
          </EmptyState>
        </section>
      )}
    </div>
  )
}
