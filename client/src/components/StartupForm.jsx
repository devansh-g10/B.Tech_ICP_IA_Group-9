import { useState } from 'react'
import { ActionError, ArenaLink } from './ArenaUI.jsx'

export const profileFields = [
  { name: 'name', label: 'Startup name', maxLength: 100, required: true },
  { name: 'summary', label: 'Business description', multiline: true, maxLength: 2000 },
  { name: 'industry', label: 'Industry', maxLength: 100 },
  { name: 'sector', label: 'Sector', maxLength: 100 },
  { name: 'stage', label: 'Business stage', maxLength: 80 },
  { name: 'businessModel', label: 'Business model', multiline: true, maxLength: 600 },
  { name: 'monthlyRevenue', label: 'Monthly revenue', numeric: true, min: 0, max: 1e12 },
  { name: 'grossMargin', label: 'Gross margin (%)', numeric: true, min: -100000, max: 100 },
  { name: 'customers', label: 'Customers or active users', numeric: true, integer: true, min: 0, max: 1e12 },
  { name: 'fundingAsk', label: 'Funding requested', numeric: true, min: 0, max: 1e12 },
  { name: 'equityOffered', label: 'Equity offered (%)', numeric: true, min: 0, max: 100 },
  { name: 'currency', label: 'Currency code', maxLength: 3, pattern: '[A-Za-z]{3}', placeholder: 'USD' },
  { name: 'growthMetrics', label: 'Growth and other business metrics', multiline: true, maxLength: 1000 },
]

export function StartupForm({ profile, extracted, action, onSave, cancelTo }) {
  const [values, setValues] = useState(profile ?? {})

  function applySuggestions() {
    const suggestions = Object.fromEntries(Object.entries(extracted).filter(([, value]) => value !== null))
    setValues((current) => ({ ...current, ...suggestions }))
  }

  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(profileFields.map(({ name, numeric }) => {
      const value = String(values[name] ?? '').trim()
      if (name === 'currency') return [name, value.toUpperCase() || null]
      return [name, value ? (numeric ? Number(value) : value) : null]
    }))
    onSave(fields)
  }

  return (
    <form className="arena-form" onSubmit={submit}>
      {extracted && <div className="arena-message">
        <p>Review the suggested values against your deck. Blank suggestions can be entered manually.</p>
        <button type="button" className="button secondary small" disabled={action.busy} onClick={applySuggestions}>Use extracted values</button>
      </div>}
      <fieldset className="arena-field-grid" disabled={action.busy}>
        {profileFields.map(({ name, label, multiline, numeric, integer, ...attributes }) => {
          const Input = multiline ? 'textarea' : 'input'
          return (
            <label key={name} className={multiline ? 'field-wide' : ''}>{label}
              <Input
                {...attributes}
                type={multiline ? undefined : numeric ? 'number' : 'text'}
                step={numeric ? (integer ? 1 : 'any') : undefined}
                rows={multiline ? 3 : undefined}
                value={values[name] ?? ''}
                onChange={(event) => setValues({ ...values, [name]: event.target.value })}
              />
              {extracted?.[name] != null && <small className="suggestion">Deck suggestion · {String(extracted[name])}</small>}
            </label>
          )
        })}
      </fieldset>
      <ActionError action={action} />
      <div className="actions">
        <button className="button primary" disabled={action.busy}>{action.busy ? 'Saving…' : 'Save draft'}</button>
        <ArenaLink to={cancelTo}>Cancel</ArenaLink>
      </div>
    </form>
  )
}

