import { Link } from 'react-router-dom'
import { ArrowRight, CircleCheck, LoaderCircle, RotateCcw } from 'lucide-react'
import { errorMessage } from '../services/api.js'

export function PageHeading({ eyebrow, title, children }) {
  return (
    <header className="arena-heading">
      <div>
        {eyebrow && <p className="eyeline">{eyebrow}</p>}
        <h1>{title}</h1>
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  )
}

export function Resource({ state, label = 'Loading…', children }) {
  if (state.loading) return <p className="arena-message resource-loading muted" role="status"><LoaderCircle aria-hidden="true" />{label}</p>
  if (state.error) return (
    <div className="arena-message">
      <p className="form-error" role="alert">{errorMessage(state.error)}</p>
      <button className="button secondary small" onClick={state.refresh}><RotateCcw aria-hidden="true" />Try again</button>
    </div>
  )
  return state.data ? children(state.data) : null
}

export function ActionError({ action }) {
  return action.error && <p className="form-error" role="alert">{action.error}</p>
}

export function ArenaLink({ to, children, primary = false }) {
  return <Link className={'button ' + (primary ? 'primary' : 'secondary')} to={to}>{children}{primary && <ArrowRight aria-hidden="true" />}</Link>
}

export function StatusTag({ children, positive = false }) {
  return <span className={'arena-tag' + (positive ? ' positive' : '')}>{positive && <CircleCheck aria-hidden="true" />}{children}</span>
}

export function formatDate(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Unscheduled'
}

export function localDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

