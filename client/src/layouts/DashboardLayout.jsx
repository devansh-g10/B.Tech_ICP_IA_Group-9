import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'

const links = {
  founder: [['My startups', '/startups'], ['My pitches', '/pitches']],
  host: [['My events', '/events']],
  admin: [],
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
          <NavLink to={'/dashboard/' + user.role}>Overview</NavLink>
          {links[user.role].map(([label, path]) => <NavLink key={path} to={path}>{label}</NavLink>)}
        </nav>
      </aside>
      <Outlet />
    </div>
  )
}

