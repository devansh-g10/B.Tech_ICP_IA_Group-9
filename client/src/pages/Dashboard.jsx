import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, Plus, BriefcaseBusiness, Mic, Radio, ShieldCheck } from 'lucide-react'
import { useResource } from '../hooks/useResource.js'
import { Resource, StatusTag, formatDate } from '../components/ArenaUI.jsx'

function FounderRow({ startup }) {
  const path = '/startups/' + startup.id
  const ready = startup.confirmationStatus === 'confirmed'
  const target = ready ? '/pitches/practice?startup=' + startup.id : path + (startup.pitchDeckUrl ? '/deck' : '/edit')
  return <li>
    <div><Link className="arena-title-link" to={path}>{startup.name}</Link><p className="muted">{startup.sector || startup.industry || 'Startup profile'}</p></div>
    <div className="actions"><StatusTag positive={ready}>{startup.confirmationStatus}</StatusTag>
      <Link className="row-action" to={target}>{ready ? 'Practice pitch' : startup.pitchDeckUrl ? 'Review deck' : 'Edit profile'}<ArrowRight /></Link></div>
  </li>
}

function HostRow({ event }) {
  const live = event.status === 'live'
  const path = '/events/' + event._id
  return <li>
    <div><Link className="arena-title-link" to={path}>{event.title}</Link><p className="muted">{formatDate(event.startsAt)}</p></div>
    <div className="actions"><StatusTag positive={live}>{event.status}</StatusTag>
      <Link className="row-action" to={event.status === 'draft' ? path + '/schedule' : path}>{event.status === 'draft' ? 'Schedule pitch' : 'View event'}<ArrowRight /></Link></div>
  </li>
}

export function Dashboard({ role }) {
  const founder = role === 'founder'
  const admin = role === 'admin'
  const base = founder ? '/startups' : '/events'
  const state = useResource(admin ? null : base)
  const Icon = admin ? ShieldCheck : founder ? BriefcaseBusiness : Radio
  const ListIcon = founder ? Mic : CalendarDays
  return <section className="dashboard">
    <header className="workspace-hero"><div className="dashboard-icon"><Icon aria-hidden="true" /></div>
      <h1>{founder ? 'Founder' : admin ? 'Admin' : 'Host'} dashboard</h1>
      {admin ? <div className="actions">
        <Link to="/admin/sharks" className="button primary">Persona editor</Link>
        <Link to="/admin/costs" className="button secondary">Token &amp; costs</Link>
      </div> : <div className="actions">
        <Link to={base + '/new'} className="button primary"><Plus />{founder ? 'Create startup' : 'Create event'}</Link>
        <Link to={founder ? '/pitches' : base} className="button secondary"><ListIcon />{founder ? 'My pitches' : 'My events'}</Link>
      </div>}
    </header>
    {admin ? <p className="arena-message muted">Configure fictional investor personas, test prompts in the sandbox, and monitor AI token usage.</p> : <section className="dashboard-records">
      <h2>{founder ? 'Your startups' : 'Event schedule'}</h2>
      <Resource state={state} label={founder ? 'Loading startups…' : 'Loading events…'}>{records => {
        if (!records.length) return <p className="arena-message muted">{founder ? 'Create your first startup to prepare a deck for the panel.' : 'Create your first event to schedule founder pitches.'}</p>
        return <ul className="arena-list">{founder ? records.map(startup => <FounderRow key={startup.id} startup={startup} />)
          : [...records].sort((a, b) => Number(b.status === 'live') - Number(a.status === 'live') || Number(a.status === 'ended') - Number(b.status === 'ended') || new Date(a.startsAt) - new Date(b.startsAt))
            .map(event => <HostRow key={event._id} event={event} />)}</ul>
      }}</Resource>
    </section>}
  </section>
}

