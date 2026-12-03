import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowUpRight, CalendarDays, Mic, Ticket } from 'lucide-react'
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
            <p className="lede">Pitch your startup to five fictional AI investors. Defend your numbers, compare offers and negotiate a deal.</p>
            <div className="actions">
              <Link className="button primary" to={user ? '/dashboard/' + user.role : '/register'}>
                {user ? 'Open dashboard' : 'Pitch as founder'} {user ? <ArrowUpRight /> : <Mic />}
              </Link>
              {!user && <Link className="button secondary" to="/register?role=host"><CalendarDays />Host an event</Link>}
              <Link className="nav-link hero-join" to="/join"><Ticket />Join with a code</Link>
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
      </section>
    </>
  )
}
