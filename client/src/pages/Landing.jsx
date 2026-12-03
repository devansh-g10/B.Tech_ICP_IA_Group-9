import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import panel from '../assets/investor-panel.png'
import sharks from '../../../server/src/ai/personas/sharks.json'
import { useAuth } from '../hooks/useAuth.js'

export function Landing() {
  const { user } = useAuth()
  return (
    <>
      <section className="hero">
        <motion.div className="shell hero-grid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.45 }}>
          <div className="hero-copy">
            <p className="eyeline">AI investor pitch battles</p>
            <h1>Enter the<br /><em>arena.</em></h1>
            <p className="lede">A startup pitch arena for founders, hosts, and audiences. Five fictional AI investors will put your pitch to the test.</p>
            <div className="actions">
              <Link className="button primary" to={user ? '/dashboard/' + user.role : '/register'}>
                {user ? 'Open dashboard' : 'Create account'}
              </Link>
              <Link className="button secondary" to="/join">Join an event</Link>
            </div>
          </div>
          <figure className="panel-art">
            <img src={panel} alt="Illustration of the five fictional investors seated under warm spotlights" fetchPriority="high" />
          </figure>
        </motion.div>
      </section>
      <section className="shell investors" aria-labelledby="investors-heading">
        <h2 id="investors-heading">Meet the investors</h2>
        <ul>
          {sharks.map((shark) => (
            <li key={shark.slug}>
              <h3>{shark.name}</h3>
              <p>{shark.specialty}</p>
            </li>
          ))}
        </ul>
        <p className="muted phase-note">Build a startup profile, review an AI-assisted deck extraction, or join an event lobby. Face the AI panel in Q&A and review simulated investment proposals.</p>
      </section>
    </>
  )
}
