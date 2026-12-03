import axios from 'axios'
import { useState } from 'react'

const fields = [
  ['name', 'Startup name', 'text', true], ['sector', 'Sector', 'text', true],
  ['stage', 'Stage', 'text'], ['monthlyRevenue', 'Monthly revenue (₹)', 'number'],
  ['grossMarginPct', 'Gross margin (%)', 'number'], ['users', 'Users', 'number'],
  ['askAmount', 'Funding ask (₹)', 'number', true], ['equityPct', 'Equity offered (%)', 'number', true],
]
const inputClass = 'block w-full rounded border border-zinc-600 bg-zinc-900 px-3 py-2 mt-1'
const buttonClass = 'rounded bg-amber-300 px-4 py-2 font-semibold text-zinc-950 disabled:opacity-50'
const endpoint = '/api/v1/startups'

export function DeckProfile() {
  const [token, setToken] = useState('')
  const [register, setRegister] = useState(false)
  const [draft, setDraft] = useState(null)
  const [values, setValues] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)
  const valuation = Number(values.askAmount) / (Number(values.equityPct) / 100)
  const isConfirmed = draft?.aiProfileConfirmed && fields.every(([key]) =>
    String(values[key] ?? '') === String(draft.profile?.[key] ?? ''))
  const config = (key, revision) => ({ headers: { Authorization: 'Bearer ' + key,
    ...(revision == null ? {} : { 'If-Match': '"' + revision + '"' }) } })
  function show(data) {
    setDraft(data)
    setValues(data.profile || {})
  }
  async function run(event, task) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try { await task() } catch (err) {
      if (token && err.response?.status === 401) { setToken(''); setDraft(null); setValues({}); setFile(null) }
      setError(err.response?.data?.error?.message || err.message)
    } finally { setBusy(false) }
  }
  async function signIn(form) {
    const body = Object.fromEntries(new FormData(form))
    const response = await axios.post('/api/v1/auth/' + (register ? 'register' : 'login'), body)
    const key = response.data.data.accessToken
    setToken(key)
    const id = new URLSearchParams(location.search).get('startup')
    if (id) show((await axios.get(endpoint + '/' + encodeURIComponent(id), config(key))).data.data)
  }
  async function upload() {
    if (!file || file.size > 15 * 1024 ** 2) throw new Error('Choose a PDF of up to 15 MB.')
    let current = draft
    if (!current) {
      current = (await axios.post(endpoint, {}, config(token))).data.data
      show(current)
      const url = new URL(location.href)
      url.searchParams.set('startup', current._id)
      history.replaceState(null, '', url)
    }
    const body = new FormData()
    body.append('deck', file)
    show((await axios.post(endpoint + '/' + current._id + '/deck', body, config(token, current.revision))).data.data)
    setFile(null)
  }
  async function confirm() {
    const body = Object.fromEntries(fields.map(([key, , type]) => {
      const value = values[key]
      return [key, value == null || value === '' ? null : type === 'number' ? Number(value) : value.trim()]
    }))
    show((await axios.post(endpoint + '/' + draft._id + '/confirm', body, config(token, draft.revision))).data.data)
  }
  return <section className="my-8 space-y-5">
    <h2 className="text-2xl font-semibold">Founder pitch deck</h2>
    {!token ? <form className="space-y-3" onSubmit={e => { const form = e.currentTarget; run(e, () => signIn(form)) }}>
      <label className="block">Email<input required type="email" name="email" autoComplete="email" className={inputClass} /></label>
      <label className="block">Password<input required minLength={8} type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} className={inputClass} /></label>
      <button disabled={busy} className={buttonClass}>{register ? 'Create founder account' : 'Sign in'}</button>
      <button disabled={busy} type="button" className="ml-4 underline" onClick={() => setRegister(!register)}>{register ? 'Use existing account' : 'Register as founder'}</button>
    </form> : <>
      <form className="space-y-3" onSubmit={e => run(e, upload)}>
        <label>Pitch deck (PDF, up to 15 MB)<input key={draft?.revision || 0} type="file" accept="application/pdf,.pdf" className={inputClass} required disabled={busy} onChange={e => setFile(e.target.files[0])} /></label>
        <p className="text-sm text-zinc-300">Deck text is sent to Gemini to suggest profile fields. Review each suggestion before confirming.</p>
        <button className={buttonClass} disabled={busy || !file}>Extract profile</button>
      </form>
      {draft?.profile && <form className="space-y-4" onSubmit={e => run(e, confirm)}>
        <h3 className="text-xl">{isConfirmed ? 'Confirmed profile' : 'Review extracted profile'}</h3>
        <p className="text-sm">{draft.deckName}</p>
        {fields.map(([key, label, type, required]) => <label key={key} className="block">{label}{required && ' *'}
          <input className={inputClass} type={type} required={required} disabled={busy} maxLength={type === 'text' ? 160 : undefined}
            step={key === 'users' ? 1 : 'any'} min={['users', 'monthlyRevenue', 'askAmount', 'equityPct'].includes(key) ? 0 : undefined}
            max={['equityPct', 'grossMarginPct'].includes(key) ? 100 : undefined} value={values[key] ?? ''}
            onChange={e => setValues({ ...values, [key]: e.target.value })} />
          {draft.evidence?.[key] && <small className="text-zinc-400">Deck excerpt · {draft.evidence[key]}</small>}
        </label>)}
        {Number.isFinite(valuation) && valuation > 0 && Number(values.equityPct) <= 100 &&
          <p>Implied post-money valuation · ₹{valuation.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</p>}
        <button disabled={busy || isConfirmed} className={buttonClass}>{isConfirmed ? 'Profile confirmed' : 'Confirm profile'}</button>
      </form>}
      <button disabled={busy} className="underline" onClick={() => { setToken(''); setDraft(null); setValues({}); setFile(null); setError('') }}>Sign out</button>
    </>}
    {busy && <p role="status">Processing…</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>
}
