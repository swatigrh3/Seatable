import { Link } from 'react-router-dom'
import { ArrowRight, LockKeyhole, Settings, UserRound } from 'lucide-react'
import { usePassenger } from '../context/PassengerContext'
import { PageHeader } from '../components/PageHeader'

export function SettingsPage() {
  const { account, demoMode, passengers } = usePassenger()

  return (
    <div>
      <PageHeader
        eyebrow="ACCOUNT"
        title="Settings."
        description="Review your account details and the privacy controls used by Seatable."
      />
      <div className="settings-page-grid">
        <section className="settings-card">
          <div className="settings-card-heading"><span className="settings-card-icon"><UserRound size={17} /></span><div><p className="eyebrow">ACCOUNT DETAILS</p><h2>Signed-in identity</h2></div></div>
          <dl className="settings-account-details">
            <div><dt>Full name</dt><dd>{account?.full_name || 'Sample-data mode'}</dd></div>
            <div><dt>Email address</dt><dd>{account?.email || 'No account email in demo mode'}</dd></div>
            <div><dt>Passenger profiles</dt><dd>{passengers.length}</dd></div>
          </dl>
          <p className="settings-note">Account identity is read-only here; passenger seat preferences can be updated from your profile.</p>
          <Link className="button button-secondary" to="/profile">Open passenger profile <ArrowRight size={15} /></Link>
        </section>
        <section className="settings-card">
          <div className="settings-card-heading"><span className="settings-card-icon"><LockKeyhole size={17} /></span><div><p className="eyebrow">PRIVACY & SECURITY</p><h2>Private by account</h2></div></div>
          <p className="settings-security-copy">{demoMode
            ? 'Sample-data mode uses fictional shared passengers. Sign in with an account for private passenger profiles.'
            : 'Your session uses an HTTP-only cookie. Passenger journeys and preferences are scoped to your account.'}</p>
          <div className="settings-security-status"><Settings size={15} /><span>{demoMode ? 'Shared sample data' : 'Account session active'}</span></div>
        </section>
      </div>
    </div>
  )
}
