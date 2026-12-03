import { Link } from 'react-router-dom'

export function StatusPage({ title, message, children }) {
  return (
    <section className="form-shell">
      <h1>{title}</h1>
      <p className="muted">{message}</p>
      <div className="actions">
        {children}
        <Link className="button secondary" to="/">Back to home</Link>
      </div>
    </section>
  )
}
