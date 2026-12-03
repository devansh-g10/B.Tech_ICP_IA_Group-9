import { Link } from 'react-router-dom'
import { BriefcaseBusiness, CalendarDays, ShieldCheck } from 'lucide-react'

const dashboards = {
  founder: {
    title: 'Founder dashboard', icon: BriefcaseBusiness,
    tools: [['My startups', '/startups'], ['My pitches', '/pitches'], ['Set up a practice pitch', '/pitches/practice']],
    modules: ['Negotiation and deal settlement', 'Performance scorecards'],
  },
  host: {
    title: 'Host dashboard', icon: CalendarDays,
    tools: [['My events', '/events'], ['Create event', '/events/new']],
    modules: ['Live voting and reactions', 'Poll management'],
  },
  admin: {
    title: 'Admin dashboard', icon: ShieldCheck, tools: [],
    modules: ['Account management', 'Event oversight', 'Investor profile management'],
  },
}

export function Dashboard({ role }) {
  const { title, icon: Icon, tools, modules } = dashboards[role]
  return (
    <section className="dashboard">
      <div className="dashboard-icon"><Icon aria-hidden="true" /></div>
      <h1>{title}</h1>
      {tools.length > 0 && <div className="actions dashboard-actions">
        {tools.map(([label, path]) => <Link key={path} className="button secondary" to={path}>{label}</Link>)}
      </div>}
      <ul className="module-list">
        {modules.map((name) => <li key={name}><span>{name}</span><span className="muted">Coming later</span></li>)}
      </ul>
    </section>
  )
}

