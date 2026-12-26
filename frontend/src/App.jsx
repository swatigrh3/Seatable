import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  Armchair,
  ArrowLeftRight,
  Bell,
  Check,
  ChevronDown,
  CircleHelp,
  History,
  Home,
  LogOut,
  Menu,
  RotateCcw,
  Settings as SettingsIcon,
  Sparkles,
  TrainFront,
  UserRound,
  X,
} from 'lucide-react'
import { api } from './services/api'
import { PassengerContext, usePassenger } from './context/PassengerContext'
import { EmptyState, LoadingState, PageHeader } from './components/PageHeader'
import { Dashboard } from './pages/Dashboard'
import { SeatsPage } from './pages/SeatsPage'
import { MatchesPage } from './pages/MatchesPage'
import { HistoryPage } from './pages/HistoryPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { ProfilePage } from './pages/ProfilePage'
import { MyJourneysPage } from './pages/MyJourneysPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { SettingsPage } from './pages/SettingsPage'
import { SeatExchangePage } from './pages/SeatExchangePage'
import { RequestsPage } from './pages/RequestsPage'
import { WelcomePage } from './pages/WelcomePage'
import { AuthPage } from './pages/AuthPage'
import './App.css'

const navigation = [
  { to: '/', label: 'Dashboard', icon: Home, end: true },
  { to: '/journeys', label: 'My journeys', icon: TrainFront },
  { to: '/seats', label: 'Explore seats', icon: Armchair },
  { to: '/matches', label: 'Smart matches', icon: Sparkles },
  { to: '/seat-exchange', label: 'Seat exchange', icon: ArrowLeftRight },
  { to: '/requests', label: 'Exchange requests', icon: ArrowLeftRight },
  { to: '/history', label: 'Exchange history', icon: History },
  { to: '/onboarding', label: 'Add a passenger', icon: UserRound },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/profile', label: 'Profile & preferences', icon: UserRound },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

const mobileNavigation = ['/', '/journeys', '/seats', '/seat-exchange', '/profile']
  .map((path) => navigation.find((item) => item.to === path))

function PassengerRequiredPage({ title, description, children }) {
  const { passengers, passengerLoadComplete } = usePassenger()
  const navigate = useNavigate()

  if (!passengerLoadComplete) {
    return <><PageHeader eyebrow="YOUR JOURNEY" title={title} description={description} /><LoadingState label="Loading passenger profiles…" /></>
  }
  if (passengers.length > 0) return children

  return (
    <div>
      <PageHeader eyebrow="PASSENGER SETUP" title={title} description={description} />
      <section className="request-empty-card">
        <EmptyState icon={UserRound} title="Add a passenger to continue">
          <span>This section uses a passenger profile and journey saved to your account.</span>
        </EmptyState>
        <div className="dialog-actions">
          <button className="button button-primary" onClick={() => navigate('/onboarding')}>Add your first passenger</button>
        </div>
      </section>
    </div>
  )
}

function BrandMark({ compact = false }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`} aria-label="Seatable">
      <span className="brand-symbol" aria-hidden="true">
        <svg viewBox="0 0 40 40" fill="none">
          <path d="M11 8v10c0 2 1.6 3.5 3.5 3.5H25" />
          <path d="m21 17.5 4 4-4 4" />
          <path d="M29 32V22c0-2-1.6-3.5-3.5-3.5H15" />
          <path d="m19 22.5-4-4 4-4" />
        </svg>
      </span>
      {!compact && <span className="brand-word">Seatable<span>.</span></span>}
    </div>
  )
}

function DemoResetDialog({ onClose, onReset, busy }) {
  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose])

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={busy ? undefined : onClose}>
      <section
        className="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="icon-button dialog-close" aria-label="Close" onClick={onClose} disabled={busy}>
          <X size={18} />
        </button>
        <span className="dialog-icon"><RotateCcw size={20} /></span>
        <h2 id="reset-title">Reset demo data?</h2>
        <p>This restores the three fictional passengers and their original seats. Existing demo requests and activity will be removed.</p>
        <div className="dialog-actions">
          <button className="button button-secondary" onClick={onClose}>Keep current data</button>
          <button className="button button-danger" onClick={onReset} disabled={busy}>
            {busy ? 'Resetting…' : 'Reset demo'}
          </button>
        </div>
      </section>
    </div>
  )
}

function HelpDialog({ onClose, demoMode }) {
  useEffect(() => {
    function closeOnEscape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="help-title" onMouseDown={(event) => event.stopPropagation()}>
        <button className="icon-button dialog-close" aria-label="Close" autoFocus onClick={onClose}><X size={18} /></button>
        <span className="dialog-icon"><CircleHelp size={20} /></span>
        <h2 id="help-title">{demoMode ? 'About this demo' : 'About Seatable'}</h2>
        <p>{demoMode ? 'Seatable uses fictional passenger and journey data. Passenger switching is for demonstration only, not secure sign-in. Seat previews do not reserve seats.' : 'Your account stores your passenger profiles, journey preferences and exchange activity. Seat previews do not reserve seats.'}</p>
        <p className="help-algorithm-copy">Exchanges require a compatible match, receiver acceptance, and final confirmation by the original requester. Either passenger can cancel before confirmation.</p>
        <div className="dialog-actions"><button className="button button-primary" onClick={onClose}>Got it</button></div>
      </section>
    </div>
  )
}

function AppShell({ account, demoMode, onAuthenticated, onSignOut }) {
  const [passengers, setPassengers] = useState([])
  const [passengerLoadComplete, setPassengerLoadComplete] = useState(false)
  const storageKey = `seatable-passenger:${demoMode ? 'demo' : account.id}`
  const [passengerId, setPassengerId] = useState(() => sessionStorage.getItem(storageKey) || '')
  const [notifications, setNotifications] = useState([])
  const [showNotifications, setShowNotifications] = useState(false)
  const [showReset, setShowReset] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [mobileMenu, setMobileMenu] = useState(false)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    let live = true
    const loadPassengers = demoMode ? api.demoPassengers : api.myPassengers
    loadPassengers()
      .then((items) => {
        if (!live) return
        setPassengers(items)
        setPassengerLoadComplete(true)
        const savedPassengerId = sessionStorage.getItem(storageKey)
        setPassengerId(items.some((item) => item.id === savedPassengerId) ? savedPassengerId : items[0]?.id || '')
      })
      .catch((cause) => {
        if (!live) return
        setPassengerLoadComplete(true)
        setError(cause.message)
      })
    return () => { live = false }
  }, [refreshKey, demoMode, storageKey])

  useEffect(() => {
    let live = true
    async function loadNotifications() {
      if (!passengerLoadComplete || !passengerId || !passengers.some((item) => item.id === passengerId)) return
      try {
        const items = await api.notifications(passengerId)
        if (live) setNotifications(items)
      } catch (cause) {
        if (live) setError(cause.message)
      }
    }
    if (passengerId) {
      sessionStorage.setItem(storageKey, passengerId)
      loadNotifications()
    }
    const timer = window.setInterval(loadNotifications, 12000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [passengerId, passengerLoadComplete, passengers, refreshKey, storageKey])

  const activePassenger = passengers.find((item) => item.id === passengerId) || null
  const refresh = useCallback(() => {
    setError('')
    setRefreshKey((key) => key + 1)
  }, [])
  const contextValue = useMemo(
    () => ({
      passengers,
      activePassenger,
      passengerId,
      setPassengerId,
      passengerLoadComplete,
      refreshKey,
      refresh,
      demoMode,
      account,
      async activatePassenger(id) {
        const nextPassengers = demoMode ? await api.demoPassengers() : await api.myPassengers()
        if (!nextPassengers.some((passenger) => passenger.id === id)) {
          throw new Error('The new passenger was saved, but could not be loaded into your account.')
        }
        setPassengers(nextPassengers)
        setPassengerId(id)
        setPassengerLoadComplete(true)
        setRefreshKey((key) => key + 1)
      },
    }),
    [passengers, activePassenger, passengerId, passengerLoadComplete, refreshKey, refresh, demoMode, account],
  )

  async function resetDemo() {
    setResetting(true)
    setError('')
    try {
      await api.resetDemo()
      setShowReset(false)
      setRefreshKey((key) => key + 1)
    } catch (cause) {
      setError(cause.message)
    } finally {
      setResetting(false)
    }
  }

  async function signOut() {
    try {
      await api.logout()
      onSignOut()
      navigate('/signin', { replace: true })
    } catch (cause) {
      setError(cause.message)
    }
  }

  const unreadCount = notifications.filter((notification) => !notification.is_read).length

  return (
    <PassengerContext.Provider value={contextValue}>
      <div className="app-shell">
        <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
          <div className="sidebar-top">
            <NavLink to="/welcome" className="brand-link" onClick={() => setMobileMenu(false)}>
              <BrandMark />
            </NavLink>
            {demoMode && <div className="demo-label"><span className="demo-dot" /> SAMPLE DATA MODE</div>}
            <nav className="primary-nav" aria-label="Main navigation">
              <p className="nav-caption">WORKSPACE</p>
              {navigation.map(({ to, label, icon: Icon, end }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`}
                  onClick={() => setMobileMenu(false)}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="sidebar-bottom">
            <button className="nav-link help-link" onClick={() => setShowHelp(true)}>
              <CircleHelp size={18} strokeWidth={1.8} /><span>Help & support</span>
            </button>
            {!demoMode && <button className="nav-link help-link" aria-label="Sign out" onClick={signOut}>
              <LogOut size={18} strokeWidth={1.8} /><span>Sign out</span>
            </button>}
            <div className="profile-card">
              <div className="avatar">{demoMode ? activePassenger?.sample_identifier || 'S' : account.full_name.slice(0, 1).toUpperCase()}</div>
              <div className="profile-copy">
                <strong>{demoMode ? activePassenger?.name || 'Sample passenger' : account.full_name}</strong>
                <span>{demoMode ? 'Demo passenger' : account.email}</span>
              </div>
              <UserRound size={16} className="profile-icon" />
            </div>
          </div>
        </aside>
        {mobileMenu && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}

        <main className="main-column">
          <header className="topbar">
            <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMobileMenu(true)}>
              <Menu size={20} />
            </button>
            <div className="breadcrumbs">
              <span>Seatable</span><span className="crumb-slash">/</span>
              <strong>{navigation.find((item) => item.to === location.pathname)?.label || (location.pathname === '/welcome' ? 'Welcome' : 'Workspace')}</strong>
            </div>
            <div className="topbar-actions">
              {passengers.length > 0 && <label className="passenger-select-label" htmlFor="passenger-select">{demoMode ? 'DEMO PASSENGER' : 'MY PASSENGER'}</label>}
              {passengers.length > 0 && <div className="select-wrap">
                <select
                  id="passenger-select"
                  value={passengerId}
                  onChange={(event) => setPassengerId(event.target.value)}
                  aria-label={demoMode ? 'Switch sample passenger' : 'Switch my passenger profile'}
                  disabled={!passengers.length}
                >
                  {passengers.map((passenger) => (
                    <option key={passenger.id} value={passenger.id}>
                      {passenger.name} · Seat {passenger.seat_number}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} aria-hidden="true" />
              </div>}
              <div className="notification-wrap">
                <button
                  className="icon-button notification-button"
                  aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
                  aria-expanded={showNotifications}
                  onClick={() => setShowNotifications((shown) => !shown)}
                >
                  <Bell size={19} />
                  {unreadCount > 0 && <span className="notification-dot" />}
                </button>
                {showNotifications && (
                  <div className="notification-popover">
                    <div className="popover-heading"><strong>Notifications</strong><span>{unreadCount} unread</span></div>
                    {unreadCount > 0 && <button
                      className="mark-all-read"
                      onClick={async () => {
                        try {
                          await api.markAllNotificationsRead(passengerId)
                          setNotifications((items) => items.map((item) => ({ ...item, is_read: 1 })))
                        } catch (cause) {
                          setError(cause.message)
                        }
                      }}
                    >Mark all as read</button>}
                    {notifications.length ? notifications.map((notification) => (
                      <div className={`notification-item ${notification.is_read ? '' : 'notification-unread'}`} key={notification.id}>
                        <span className="notification-bullet" />
                        <div><p>{notification.message}</p><small>{new Date(notification.created_at).toLocaleString()}</small></div>
                        {!notification.is_read && (
                          <button
                            className="mark-read"
                            aria-label="Mark notification as read"
                            onClick={async () => {
                              try {
                                await api.markNotificationRead(notification.id)
                                setNotifications((items) => items.map((item) => item.id === notification.id ? { ...item, is_read: 1 } : item))
                              } catch (cause) {
                                setError(cause.message)
                              }
                            }}
                          ><Check size={15} /></button>
                        )}
                      </div>
                    )) : <p className="popover-empty">You’re all caught up. New activity will appear here.</p>}
                  </div>
                )}
              </div>
              {demoMode
                ? <button className="reset-button" aria-label="Reset demo data" onClick={() => setShowReset(true)}><RotateCcw size={15} /><span>Reset demo</span></button>
                : <button className="reset-button" aria-label="Sign out" onClick={signOut}><LogOut size={15} /><span>Sign out</span></button>}
            </div>
          </header>

          {error && <div className="global-error" role="alert"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={16} /></button></div>}
          <div className="page-content">
            {demoMode && passengerLoadComplete && !passengers.length ? (
              <div className="empty-page"><h1>Seatable needs its sample data.</h1><p className="page-description">Start the backend and retry to load the fictional demo passengers.</p><button className="button button-primary" onClick={refresh}>Retry connection</button></div>
            ) : (
            <Routes>
              <Route path="/" element={<PassengerRequiredPage title="Your dashboard" description="Your ticket, journey overview and exchange activity appear here."><Dashboard /></PassengerRequiredPage>} />
              <Route path="/journeys" element={<MyJourneysPage />} />
              <Route path="/seats" element={<PassengerRequiredPage title="Explore seats" description="View the saved seat assignment and real availability for your journey."><SeatsPage /></PassengerRequiredPage>} />
              <Route path="/matches" element={<PassengerRequiredPage title="Smart matches" description="Review compatible passengers for your saved journey."><MatchesPage /></PassengerRequiredPage>} />
              <Route path="/seat-exchange" element={<PassengerRequiredPage title="Seat exchange" description="Find compatible passengers and manage confirmed, locked seat exchanges."><SeatExchangePage /></PassengerRequiredPage>} />
              <Route path="/requests" element={<PassengerRequiredPage title="Exchange requests" description="Manage incoming, outgoing, and accepted seat exchanges."><RequestsPage /></PassengerRequiredPage>} />
              <Route path="/history" element={<PassengerRequiredPage title="Exchange history" description="Review persisted requests and activity for your passenger profile."><HistoryPage /></PassengerRequiredPage>} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route path="/profile" element={<PassengerRequiredPage title="Profile & preferences" description="Manage passenger details and saved seat preferences."><ProfilePage /></PassengerRequiredPage>} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/signin" element={account ? <Navigate to="/" replace /> : <AuthPage mode="signin" onAuthenticated={onAuthenticated} />} />
              <Route path="/signup" element={account ? <Navigate to="/" replace /> : <AuthPage mode="signup" onAuthenticated={onAuthenticated} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            )}
          </div>
        </main>
        <nav className="mobile-nav" aria-label="Mobile navigation">
          {mobileNavigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => `mobile-nav-item ${isActive ? 'mobile-nav-active' : ''}`}>
            <Icon size={19} /><span>{label === 'Explore seats' ? 'Seats' : label === 'Smart matches' ? 'Matches' : label === 'Seat exchange' ? 'Exchange' : label === 'My journeys' ? 'Journeys' : label === 'Profile & preferences' ? 'Profile' : 'Home'}</span>
            </NavLink>
          ))}
        </nav>
        {showReset && <DemoResetDialog onClose={() => setShowReset(false)} onReset={resetDemo} busy={resetting} />}
        {showHelp && <HelpDialog onClose={() => setShowHelp(false)} demoMode={demoMode} />}
      </div>
    </PassengerContext.Provider>
  )
}

export default function App() {
  const [identity, setIdentity] = useState({ status: 'loading', account: null, demoMode: false, error: '' })
  const [checkKey, setCheckKey] = useState(0)

  useEffect(() => {
    function handleSessionExpired() {
      setIdentity({ status: 'signed-out', account: null, demoMode: false, error: '' })
    }
    window.addEventListener('seatable:session-expired', handleSessionExpired)
    return () => window.removeEventListener('seatable:session-expired', handleSessionExpired)
  }, [])

  useEffect(() => {
    let live = true
    api.currentAccount()
      .then((result) => {
        if (!live) return
        setIdentity(result.mode === 'demo'
          ? { status: 'ready', account: null, demoMode: true, error: '' }
          : { status: 'ready', account: result, demoMode: false, error: '' })
      })
      .catch((cause) => {
        if (!live) return
        setIdentity(cause.status === 401
          ? { status: 'signed-out', account: null, demoMode: false, error: '' }
          : { status: 'error', account: null, demoMode: false, error: cause.message })
      })
    return () => { live = false }
  }, [checkKey])

  if (identity.status === 'loading') {
    return <div className="auth-loading" role="status">Connecting to Seatable…</div>
  }
  if (identity.status === 'error') {
    return <div className="auth-loading auth-loading-error" role="alert"><p>{identity.error}</p><button className="button button-primary" onClick={() => setCheckKey((key) => key + 1)}>Retry connection</button></div>
  }
  if (identity.status === 'ready') {
    return <AppShell
      account={identity.account}
      demoMode={identity.demoMode}
      onAuthenticated={(account) => setIdentity({ status: 'ready', account, demoMode: false, error: '' })}
      onSignOut={() => setIdentity({ status: 'signed-out', account: null, demoMode: false, error: '' })}
    />
  }

  return (
    <Routes>
      <Route path="/" element={<WelcomePage />} />
      <Route path="/welcome" element={<WelcomePage />} />
      <Route path="/signin" element={<AuthPage mode="signin" onAuthenticated={(account) => setIdentity({ status: 'ready', account, demoMode: false, error: '' })} />} />
      <Route path="/signup" element={<AuthPage mode="signup" onAuthenticated={(account) => setIdentity({ status: 'ready', account, demoMode: false, error: '' })} />} />
      <Route path="*" element={<Navigate to="/signin" replace />} />
    </Routes>
  )
}
