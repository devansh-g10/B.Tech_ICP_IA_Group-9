import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { UserRoundPlus, LogIn } from 'lucide-react'
import { useAuth } from '../hooks/useAuth.js'
import { errorMessage } from '../services/api.js'

export function AuthPage({ action }) {
  const registration = action === 'register'
  const [params] = useSearchParams()
  const FormIcon = registration ? UserRoundPlus : LogIn
  const { user, status, signIn } = useAuth()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (user) return <Navigate to={'/dashboard/' + user.role} replace />

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      const account = await signIn(action, fields)
      navigate('/dashboard/' + account.role, { replace: true })
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="form-shell">
      <FormIcon className="form-icon" aria-hidden="true" />
      <h1>{registration ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">{registration ? 'Join the arena as a founder or host.' : 'Access your arena dashboard.'}</p>
      <form onSubmit={submit}>
        {registration && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'} required minLength={registration ? 12 : 1} maxLength={72} aria-describedby={registration ? 'password-hint' : undefined} />
          {registration && <small id="password-hint" className="muted">Use at least 12 characters.</small>}
        </label>
        {registration && (
          <label>Role
            <select name="role" defaultValue={params.get('role') === 'host' ? 'host' : 'founder'}><option value="founder">Founder</option><option value="host">Host</option></select>
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy || status === 'loading'}>{busy ? 'Submitting…' : registration ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="form-switch">
        {registration ? 'Already registered? ' : 'New to the arena? '}
        <Link to={registration ? '/login' : '/register'}>{registration ? 'Sign in' : 'Create an account'}</Link>
      </p>
    </section>
  )
}
