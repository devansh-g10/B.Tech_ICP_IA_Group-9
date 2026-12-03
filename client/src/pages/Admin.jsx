import { useState } from 'react'
import toast from 'react-hot-toast'
import { ActionError, PageHeading, Resource } from '../components/ArenaUI.jsx'
import { useAction } from '../hooks/useAction.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'

function SharkEditorCard({ shark, onSaved }) {
  const [form, setForm] = useState(shark)
  const [pitchText, setPitchText] = useState('We run a hostel tiffin subscription in 3 cities at ₹4.2L monthly revenue, asking ₹50L for 5%.')
  const [reply, setReply] = useState(null)
  const action = useAction()

  function save(event) {
    event.preventDefault()
    action.run(async () => {
      const payload = {
        name: form.name,
        specialty: form.specialty,
        thesis: form.thesis,
        personality: form.personality || '',
        tone: form.tone || '',
        catchphrase: form.catchphrase || '',
        systemPrompt: form.systemPrompt || '',
        riskAppetite: Number(form.riskAppetite),
        valuationDiscipline: Number(form.valuationDiscipline),
        defaultBudget: Number(form.defaultBudget),
        voiceId: form.voiceId || '',
      }
      await api.put('/admin/sharks/' + shark._id, payload)
      toast.success(`${form.name} persona updated.`)
      onSaved()
    })
  }

  function runSandbox() {
    action.run(async () => {
      const { data } = await api.post('/admin/sharks/' + shark._id + '/test', { pitchText })
      setReply(data.data)
    })
  }

  return (
    <form className="arena-form" onSubmit={save}>
      <h2>{shark.name} ({shark.slug})</h2>
      <div className="arena-field-grid">
        <label>Name<input value={form.name} required onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label>Specialty<input value={form.specialty} required onChange={e => setForm({ ...form, specialty: e.target.value })} /></label>
        <label className="field-wide">Thesis<textarea rows={2} value={form.thesis} required onChange={e => setForm({ ...form, thesis: e.target.value })} /></label>
        <label className="field-wide">System prompt<textarea rows={3} value={form.systemPrompt ?? ''} onChange={e => setForm({ ...form, systemPrompt: e.target.value })} /></label>
        <label>Risk appetite (1–5)<input type="number" min={1} max={5} value={form.riskAppetite ?? 3} onChange={e => setForm({ ...form, riskAppetite: e.target.value })} /></label>
        <label>Valuation discipline (1–5)<input type="number" min={1} max={5} value={form.valuationDiscipline ?? 3} onChange={e => setForm({ ...form, valuationDiscipline: e.target.value })} /></label>
        <label>Default budget<input type="number" min={0} value={form.defaultBudget ?? 20000000} onChange={e => setForm({ ...form, defaultBudget: e.target.value })} /></label>
        <label>Voice ID<input value={form.voiceId ?? ''} onChange={e => setForm({ ...form, voiceId: e.target.value })} /></label>
      </div>
      <div className="actions">
        <button className="button primary small" disabled={action.busy}>Save persona</button>
      </div>
      <div className="arena-message">
        <strong>Test chat sandbox</strong>
        <label className="field-wide">Sample pitch
          <textarea rows={2} value={pitchText} onChange={e => setPitchText(e.target.value)} />
        </label>
        <button type="button" className="button secondary small" disabled={action.busy} onClick={runSandbox}>
          Test shark question
        </button>
        {reply && <p className="muted">[{reply.mode}] {reply.shark}: {reply.reply?.text}</p>}
      </div>
      <ActionError action={action} />
    </form>
  )
}

export function AdminSharks() {
  const state = useResource('/admin/sharks')
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Admin console" title="Shark persona editor" />
      <Resource state={state} label="Loading shark personas…">{(sharks) => (
        sharks.length
          ? <div className="arena-section">{sharks.map((s) => <SharkEditorCard key={s._id} shark={s} onSaved={state.refresh} />)}</div>
          : <p className="arena-message muted">No sharks seeded yet. Run the server seed script to populate personas.</p>
      )}</Resource>
    </section>
  )
}

export function AdminCosts() {
  const state = useResource('/admin/costs')
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Admin console" title="AI token & cost usage">
        <button className="button secondary small" onClick={state.refresh}>Refresh</button>
      </PageHeading>
      <Resource state={state} label="Loading token metrics…">{(data) => (
        <>
          <dl className="arena-facts">
            <div><dt>Total input tokens</dt><dd>{data.totals.input.toLocaleString()}</dd></div>
            <div><dt>Total output tokens</dt><dd>{data.totals.output.toLocaleString()}</dd></div>
            <div><dt>Estimated cost (INR)</dt><dd>₹{data.totals.estimatedCostInr}</dd></div>
            <div><dt>Active/total events</dt><dd>{data.eventCount}</dd></div>
          </dl>
          <section className="arena-section">
            <h2>Recent pitch usage</h2>
            <ul className="arena-list">
              {data.pitches.map((row) => (
                <li key={row.id}>
                  <span><strong>{row.startupName}</strong> · {row.mode} ({row.phase})</span>
                  <span className="muted">{row.input} in / {row.output} out</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}</Resource>
    </section>
  )
}
