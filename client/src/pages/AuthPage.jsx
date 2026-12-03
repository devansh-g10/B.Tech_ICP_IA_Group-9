import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth.js'
import { errorMessage } from '../services/api.js'

export function AuthPage({ action }) {
  const registration = action === 'register'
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
      <h1>{registration ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">{registration ? 'Join the arena as a founder or host.' : 'Access your arena dashboard.'}</p>
      <form onSubmit={submit}>
        {registration && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={80} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'} required minLength={registration ? 12 : 1} maxLength={72} /></label>
        {registration && (
          <label>Role
            <select name="role"><option value="founder">Founder</option><option value="host">Host</option></select>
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
