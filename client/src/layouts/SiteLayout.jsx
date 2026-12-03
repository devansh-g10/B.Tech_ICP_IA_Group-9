import { useState } from 'react'
import { Link, Outlet, useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { Ticket, LayoutDashboard, LogIn, LogOut } from 'lucide-react'
import { Brand } from '../components/Brand.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { errorMessage } from '../services/api.js'

export function SiteLayout() {
  const { user, signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)
  const navigate = useNavigate()

  async function logout() {
    setSigningOut(true)
    try {
      await signOut()
      navigate('/', { replace: true })
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="shell nav">
          <Brand />
          <nav aria-label="Main navigation">
            <Link className="nav-link" to="/join"><Ticket aria-hidden="true" />Join event</Link>
            {user ? (
              <>
                <Link className="nav-link" to={'/dashboard/' + user.role}><LayoutDashboard aria-hidden="true" />Dashboard</Link>
                <button className="button secondary small" onClick={logout} disabled={signingOut}><LogOut aria-hidden="true" />Sign out</button>
              </>
            ) : (
              <Link className="button secondary small" to="/login"><LogIn aria-hidden="true" />Sign in</Link>
            )}
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1}><Outlet /></main>
      <footer className="shell footer">
        <span>Shark Tank Arena</span>
        <span>Educational simulation. Not investment advice. Sharks are fictional AI characters.</span>
      </footer>
    </>
  )
}
