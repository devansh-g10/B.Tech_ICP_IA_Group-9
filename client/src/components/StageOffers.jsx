import { useRef, useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { ActionError } from './ArenaUI.jsx'
import { useAction } from '../hooks/useAction.js'
import { api } from '../services/api.js'

function emptyTerms(offer) {
  return offer.terms ?? { instrument: 'EQUITY', amount: offer.amount, equity: offer.equity,
    annualInterest: 0, termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [] }
}

const fields = [
  ['amount', 'Investment amount'], ['equity', 'Equity (%)'], ['annualInterest', 'Annual interest (%)'],
  ['termMonths', 'Term (months)'], ['royaltyRate', 'Royalty (%)'], ['royaltyCap', 'Royalty cap'],
]

function CounterDialog({ pitchId, offer, money, busy, error, close, submit }) {
  const ref = useRef(null)
  const initial = emptyTerms(offer)
  const [draft, setDraft] = useState({
    instrument: initial.instrument,
    amount: initial.amount,
    equity: initial.equity,
    annualInterest: initial.annualInterest,
    termMonths: initial.termMonths,
    royaltyRate: initial.royaltyRate,
    royaltyCap: initial.royaltyCap,
    message: 'Would the panel consider these terms?',
  })
  const [advice, setAdvice] = useState(null)
  const coach = useAction()
  useEffect(() => { ref.current?.showModal() }, [])

  const equityNum = Number(draft.equity)
  const amountNum = Number(draft.amount)
  const impliedPost = equityNum > 0 && amountNum > 0 ? amountNum / (equityNum / 100) : null
  const founderStake = Number.isFinite(equityNum) ? Math.max(0, 100 - equityNum).toFixed(2) : '—'

  function askCoach() {
    coach.run(async () => {
      const { data } = await api.post('/pitches/' + pitchId + '/coach', { offerId: offer._id })
      const suggestion = data.data
      setAdvice(suggestion)
      setDraft((prev) => ({
        ...prev,
        amount: suggestion.suggestedAmount,
        equity: suggestion.suggestedEquity,
        message: suggestion.suggestedMessage,
      }))
    })
  }

  return (
    <dialog ref={ref} className="stage-dialog" onCancel={close} aria-labelledby="counter-title">
      <form className="arena-form" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const updated = Object.fromEntries(fields.map(([name]) => [name, Number(draft[name])]))
        const partners = initial.partners.map(({ sharkId }, index) => ({ sharkId, contribution: Number(form.get('partner' + index)) }))
        submit({ terms: { ...updated, instrument: draft.instrument, partners }, message: draft.message })
      }}>
        <div className="stage-offer-heading">
          <h2 id="counter-title">Counter this offer</h2>
          <button type="button" className="button secondary small" disabled={busy || coach.busy} onClick={askCoach}>
            {coach.busy ? 'Analyzing…' : 'AI Counter Coach'}
          </button>
        </div>
        {(error || coach.error) && <p className="form-error" role="alert">{error || coach.error}</p>}
        {advice && (
          <div className="arena-message">
            <p><strong>AI Coach ({advice.mode}):</strong> {advice.rationale}</p>
            <ul>{advice.talkingPoints.map((pt, i) => <li key={i} className="muted">• {pt}</li>)}</ul>
          </div>
        )}
        <div className="arena-message">
          <p>
            <strong>Live simulator:</strong>{' '}
            {impliedPost ? `Post-money ${money(impliedPost)}` : 'Non-equity structure'} · Founder stake {founderStake}%
          </p>
        </div>
        <label>Financing<select name="instrument" value={draft.instrument} onChange={(e) => setDraft({ ...draft, instrument: e.target.value })}>
          {['EQUITY', 'DEBT', 'ROYALTY', 'MIXED'].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <div className="arena-field-grid">
          {fields.map(([name, label]) => <label key={name}>{label}
            <input name={name} type="number" min="0" step={name === 'termMonths' ? '1' : '0.01'} required
              value={draft[name]} onChange={(e) => setDraft({ ...draft, [name]: e.target.value })} />
          </label>)}
          {initial.partners.map(({ contribution }, index) => <label key={index}>Investor {index + 1} commitment
            <input name={'partner' + index} type="number" min="0.01" step="0.01" required defaultValue={contribution} />
          </label>)}
        </div>
        <label>Message<textarea name="message" required maxLength={500} value={draft.message}
          onChange={(e) => setDraft({ ...draft, message: e.target.value })} /></label>
        <div className="actions">
          <button className="button primary" disabled={busy}>Send counter</button>
          <button className="button secondary" type="button" disabled={busy} onClick={close}>Cancel</button>
        </div>
      </form>
    </dialog>
  )
}

export function StageOffers({ stage, role, connected, send, now }) {
  const [counter, setCounter] = useState(null)
  const action = useAction((error) => error.message)
  const requests = useRef(new Map())
  const currency = stage.currency && /^[A-Z]{3}$/.test(stage.currency) ? stage.currency : null
  const money = (value) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined,
    currency ? { style: 'currency', currency, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 }).format(value)
  const name = (id) => stage.panel.find((item) => item.id === id)?.name ?? 'Investor'

  function respond(offer, kind, details) {
    const payload = { offerId: offer._id, version: offer.version ?? 0, action: kind, ...details }
    const key = JSON.stringify(payload)
    const requestId = requests.current.get(key) ?? crypto.randomUUID()
    requests.current.set(key, requestId)
    action.run(async () => {
      await send('founder:offer-response', { ...payload, requestId })
      setCounter(null)
    })
  }

  return <section className="stage-surface">
    <h2>Offer board</h2>
    {!stage.offers.length && <p className="muted">Validated offers will appear here.</p>}
    <ul className="stage-offers">
      {stage.offers.map((offer) => {
        const terms = emptyTerms(offer)
        const names = terms.partners?.length ? terms.partners.map(({ sharkId }) => name(sharkId)).join(' + ') : name(offer.shark)
        const available = connected && !stage.pausedAt && ['OFFERS', 'NEGOTIATION'].includes(stage.phase) &&
          offer.status === 'offered' && (!offer.expiresAt || new Date(offer.expiresAt).getTime() > now)
        const founderPct = Math.max(0, Math.min(100, 100 - (offer.equity ?? 0)))
        return <motion.li key={offer._id} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}>
          <div className="stage-offer-heading"><strong>{names}</strong><span className="arena-tag">{offer.status}</span></div>
          <strong className="stage-amount">{money(offer.amount)}</strong>
          <p>{terms.instrument} · {offer.equity}% equity (Founder retains {founderPct.toFixed(1)}%)</p>
          <div aria-label="Equity split" style={{ height: 6, borderRadius: 99, overflow: 'hidden', background: '#ffffff1a', marginBlock: '0.4rem', display: 'flex' }}>
            <span style={{ width: `${founderPct}%`, background: '#10b981' }} />
            <span style={{ width: `${100 - founderPct}%`, background: '#f59e0b' }} />
          </div>
          {offer.status === 'offered' && offer.expiresAt && <p className="muted">Offer expires {new Date(offer.expiresAt).toLocaleTimeString()}</p>}
          {offer.calculations?.postMoney != null && <p className="muted">Post-money valuation {money(offer.calculations.postMoney)}{offer.calculations?.revenueMultiple ? ` (${offer.calculations.revenueMultiple}x rev)` : ''}</p>}
          {offer.calculations?.debtRepayment != null && <p className="muted">Total repayment {money(offer.calculations.debtRepayment)} over {terms.termMonths} months</p>}
          {terms.royaltyRate > 0 && <p className="muted">Royalty {terms.royaltyRate}% up to {money(terms.royaltyCap)}</p>}
          {terms.partners.map(({ sharkId, contribution }) => <p key={sharkId} className="muted">{name(sharkId)} · {money(contribution)}</p>)}
          {available && role === 'founder' && <div className="actions">
            <button className="button primary small" disabled={action.busy} onClick={() => respond(offer, 'accept')}>Accept</button>
            <button className="button secondary small" disabled={action.busy} onClick={() => respond(offer, 'reject')}>Reject</button>
            <button className="button secondary small" disabled={action.busy} onClick={() => setCounter(offer)}>Counter &amp; Coach</button>
          </div>}
          {available && role === 'host' && <button className="button secondary small" disabled={action.busy} onClick={() => respond(offer, 'withdraw')}>Withdraw</button>}
        </motion.li>
      })}
    </ul>
    {counter && <CounterDialog pitchId={stage.id} offer={counter} money={money} busy={action.busy} error={action.error} close={() => setCounter(null)}
      submit={(details) => respond(counter, 'counter', details)} />}
    {action.busy && <p className="muted" role="status">Processing offer response…</p>}
    <ActionError action={action} />

    {stage.history.length > 0 && <details className="stage-history">
      <summary>Negotiation history</summary>
      <ol>{stage.history.map(({ speaker, text, at }, index) => <li key={index}><strong>{speaker}</strong> · {text} <small className="muted">{new Date(at).toLocaleTimeString()}</small></li>)}</ol>
    </details>}
  </section>
}
