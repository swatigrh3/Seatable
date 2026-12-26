import { Link } from 'react-router-dom'
import { Armchair, ArrowLeftRight, ArrowRight, BusFront, CheckCircle2, TrainFront } from 'lucide-react'

export function WelcomePage() {
  return (
    <div className="welcome-page">
      <section className="welcome-hero">
        <div className="welcome-copy">
          <span className="welcome-overline"><i /> A MORE THOUGHTFUL WAY TO TRAVEL</span>
          <h1>A better seat.<br />A better journey.</h1>
          <p>Keep your passenger profile, seat preferences and exchange activity together in one considered travel space.</p>
          <div className="welcome-actions"><Link className="button button-primary" to="/signup">Create your account <ArrowRight size={16} /></Link><Link className="button button-secondary" to="/signin">Sign in</Link></div>
          <p className="welcome-privacy"><CheckCircle2 size={14} /> Seatable is an independent project, not connected to transport operators.</p>
        </div>
        <div className="welcome-illustration" aria-label="Illustration of two seats exchanging positions">
          <div className="welcome-route-line" />
          <div className="welcome-seat-card"><span>YOUR SEAT</span><strong>24</strong><small>AISLE · COACH A</small></div>
          <div className="welcome-swap"><ArrowLeftRight size={22} /></div>
          <div className="welcome-seat-card welcome-seat-target"><span>A BETTER FIT</span><strong>25</strong><small>WINDOW · COACH A</small></div>
          <div className="welcome-transport"><BusFront size={15} /> BUS <span>·</span><TrainFront size={15} /> TRAIN</div>
          <div className="welcome-tag">TRAVEL TOGETHER. SIT BETTER.</div>
        </div>
      </section>
      <section className="welcome-how">
        <div><p className="eyebrow">HOW IT WORKS</p><h2>Good journeys begin with a better fit.</h2></div>
        <div className="welcome-steps">
          <article><span>01</span><Armchair size={18} /><h3>Share your seat</h3><p>Add your journey, assigned seat and the seat features you prefer.</p></article>
          <article><span>02</span><ArrowLeftRight size={18} /><h3>Explore together</h3><p>Compare preferences with other passengers travelling the same route.</p></article>
          <article><span>03</span><CheckCircle2 size={18} /><h3>Confirm with care</h3><p>An exchange should update only after both passengers and the system are ready.</p></article>
        </div>
      </section>
      <section className="welcome-note"><span className="welcome-note-mark"><CheckCircle2 size={18} /></span><div><strong>Mutual consent, clear status.</strong><p>Matches, requests, temporary seat locks, and confirmed assignments are persisted. Both seats change only after the original requester confirms.</p></div><Link className="inline-link" to="/signup">Create an account <ArrowRight size={15} /></Link></section>
      <footer className="welcome-footer"><span>Seatable<span>.</span> · Travel together. Sit better.</span><Link to="/signin">Sign in to your account</Link></footer>
    </div>
  )
}
