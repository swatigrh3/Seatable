import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { api } from '../services/api'

export function AuthPage({ mode, onAuthenticated }) {
  const signingUp = mode === 'signup'
  const navigate = useNavigate()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const account = signingUp
        ? await api.registerAccount({ full_name: fullName, email, password })
        : await api.login({ email, password })
      onAuthenticated(account)
      navigate('/', { replace: true })
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-story">
        <Link className="auth-brand" to="/" aria-label="Seatable home">
          <span className="brand-symbol" aria-hidden="true">
            <svg viewBox="0 0 40 40" fill="none">
              <path d="M11 8v10c0 2 1.6 3.5 3.5 3.5H25" />
              <path d="m21 17.5 4 4-4 4" />
              <path d="M29 32V22c0-2-1.6-3.5-3.5-3.5H15" />
              <path d="m19 22.5-4-4 4-4" />
            </svg>
          </span>
          <span>Seatable<span>.</span></span>
        </Link>
        <div className="auth-story-copy">
          <p className="welcome-overline"><i /> A MORE THOUGHTFUL WAY TO TRAVEL</p>
          <h1>A better seat.<br />A better journey.</h1>
          <p>Keep your journey, preferences and seat-exchange activity together in one considered travel space.</p>
          <div className="auth-story-detail"><ShieldCheck size={17} /><span>Your passenger profiles are private to your account.</span></div>
        </div>
        <span className="auth-story-footer">TRAVEL TOGETHER. SIT BETTER.</span>
      </section>

      <section className="auth-form-side">
        <form className="auth-card" onSubmit={submit}>
          <p className="eyebrow">{signingUp ? 'CREATE YOUR ACCOUNT' : 'WELCOME BACK'}</p>
          <h2>{signingUp ? 'Start with Seatable.' : 'Sign in to Seatable.'}</h2>
          <p className="auth-card-copy">{signingUp ? 'Create a secure account to save your passenger profiles and preferences.' : 'Your journeys and preferences are waiting for you.'}</p>

          {signingUp && (
            <label className="form-field">
              <span>Full name</span>
              <input value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={100} autoComplete="name" required />
            </label>
          )}
          <label className="form-field">
            <span>Email address</span>
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} autoComplete="email" required />
          </label>
          <label className="form-field">
            <span>Password</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={signingUp ? 12 : 1} maxLength={128} autoComplete={signingUp ? 'new-password' : 'current-password'} required />
            {signingUp && <small>Use at least 12 characters.</small>}
          </label>
          {error && <div className="inline-error" role="alert">{error}</div>}
          <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Please wait…' : signingUp ? 'Create account' : 'Sign in'} <ArrowRight size={16} />
          </button>
          <p className="auth-switch">
            {signingUp ? 'Already have an account?' : 'New to Seatable?'}{' '}
            <Link to={signingUp ? '/signin' : '/signup'}>{signingUp ? 'Sign in' : 'Create an account'}</Link>
          </p>
        </form>
        <Link className="auth-back-link" to="/">Back to Seatable overview</Link>
      </section>
    </main>
  )
}
