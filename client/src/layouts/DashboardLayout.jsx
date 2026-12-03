import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import { CalendarDays, BriefcaseBusiness, Mic, LayoutDashboard, Bot, Coins } from 'lucide-react'

const links = {
  founder: [['My startups', '/startups', BriefcaseBusiness], ['My pitches', '/pitches', Mic]],
  host: [['My events', '/events', CalendarDays]],
  admin: [['Persona editor', '/admin/sharks', Bot], ['Token & costs', '/admin/costs', Coins]],
}

export function DashboardLayout() {
  const { user } = useAuth()

  return (
    <div className="shell workspace">
      <aside aria-label="Account">
        <p className="eyeline">{user.role}</p>
        <strong>{user.name}</strong>
        <span className="muted">{user.email}</span>
        <nav className="workspace-nav" aria-label="Workspace">
          <NavLink to={'/dashboard/' + user.role}><LayoutDashboard aria-hidden="true" />Overview</NavLink>
          {links[user.role].map(([label, path, Icon]) => <NavLink key={path} to={path}><Icon aria-hidden="true" />{label}</NavLink>)}
        </nav>
      </aside>
      <Outlet />
    </div>
  )
}

