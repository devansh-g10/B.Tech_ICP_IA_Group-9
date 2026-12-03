import { useState } from 'react'
import { ActionError, Resource } from './ArenaUI.jsx'
import { useAction } from '../hooks/useAction.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'

export function PitchAiPanel({ pitch, path, user, onPhaseChange, onContinueManually }) {
  const resource = useResource(path + '/ai')
  const action = useAction()
  const [text, setText] = useState('')
  const founder = user?.role === 'founder'
  const controls = user?.role === 'host' || pitch.mode === 'practice'

  function send(endpoint, payload, method = 'post') {
    action.run(async () => {
      const { data } = await api[method](path + '/ai/' + endpoint, payload, { timeout: 155000 })
      setText('')
      if (data.data.complete && pitch.phase === 'QNA') onPhaseChange()
      else resource.refresh()
    })
  }

  return (
    <section className="arena-section">
      <div className="arena-heading">
        <h2>Investor Q&A</h2>
        <button className="button secondary small" disabled={action.busy} onClick={resource.refresh}>Refresh Q&A</button>
      </div>
      <Resource state={resource} label="Loading the investor session…">{(session) => {
        if (!session.started && pitch.phase !== 'QNA') return null
        const question = session.question
        const submit = (nextAction) => send('submit', {
          action: nextAction, questionId: question.id, ...(nextAction === 'answer' ? { text } : {}),
        })
        return <>
          {session.turns.length > 0 && <ul className="arena-list ai-turns">{session.turns.map((turn) => (
            <li key={turn.id}>
              <strong>{turn.shark}</strong><p>{turn.text}</p>
              <p className="muted">{turn.skipped ? 'Question skipped' : turn.answer}</p>
            </li>
          ))}</ul>}
          {session.reaction && <p className="arena-message"><strong>{session.reaction.shark}</strong>{session.reaction.text}</p>}
          {session.complete && <div className="arena-message">
            <h3>Panel feedback</h3>
            <p>{session.feedback.summary}</p>
            {session.feedback.strengths.length > 0 && <div><strong>Strengths</strong><ul>{session.feedback.strengths.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
            {session.feedback.improvements.length > 0 && <div><strong>Improvements</strong><ul>{session.feedback.improvements.map((item, index) => <li key={index}>{item}</li>)}</ul></div>}
            {pitch.phase === 'QNA' && <button className="button primary" disabled={action.busy} onClick={() => send('recover', {})}>Save final results</button>}
          </div>}
          {!session.complete && pitch.phase === 'QNA' && <>
            {!session.started && !founder && <p className="arena-message muted">Waiting for the founder to submit a pitch.</p>}
            {session.paused && <p className="arena-message muted" role="status">The investor panel is paused.</p>}
            {question && <div className="arena-message"><p className="eyeline">{question.shark} · Question {question.id} of up to {session.questionLimit}</p><p>{question.text}</p></div>}
            {founder && (!session.started || (question && !session.paused)) && (
              <form className="arena-form" onSubmit={(event) => {
                event.preventDefault()
                if (question) submit('answer')
                else send('start', { founderPitch: text })
              }}>
                <label>{question ? 'Your answer' : 'Founder pitch'}
                  <textarea rows={5} value={text} required maxLength={6000} disabled={action.busy}
                    onChange={(event) => setText(event.target.value)} />
                </label>
                <button className="button primary" disabled={action.busy || !text.trim()}>
                  {question ? 'Submit answer' : 'Start investor Q&A'}
                </button>
              </form>
            )}
            {controls && question && <div className="actions">
              <button className="button secondary small" disabled={action.busy} onClick={() => send('pause', { paused: !session.paused }, 'patch')}>
                {session.paused ? 'Resume Q&A' : 'Pause Q&A'}
              </button>
              <button className="button secondary small" disabled={action.busy || session.paused} onClick={() => submit('skip')}>Skip question</button>
              <button className="button secondary small" disabled={action.busy} onClick={() => submit('finish')}>Finish Q&A</button>
            </div>}
            {session.started && !question && <button className="button secondary small" disabled={action.busy} onClick={() => send('recover', {})}>Recover Q&A</button>}
            {!session.started && controls && <button className="button secondary small" disabled={action.busy} onClick={onContinueManually}>Continue without AI</button>}
          </>}
        </>
      }}</Resource>
      {action.busy && <p role="status" className="muted">Processing the investor panel…</p>}
      <ActionError action={action} />
    </section>
  )
}

export function PitchOffers({ offers, panel }) {
  return (
    <section className="arena-section">
      <h2>Simulated investment proposals</h2>
      {!offers.length ? <p className="muted">The panel has no validated offers.</p> : (
        <ul className="arena-list">{offers.map((offer) => {
          const terms = offer.terms
          const name = (id) => panel.find(({ shark }) => shark === id)?.name ?? 'Investor'
          return <li key={offer._id}>
            <div>
              <strong>{terms?.partners?.length ? terms.partners.map(({ sharkId }) => name(sharkId)).join(' + ') : name(offer.shark)}</strong>
              <p>{terms?.instrument ?? 'EQUITY'} · {offer.amount.toLocaleString()} · {offer.equity}% equity</p>
              {terms?.termMonths > 0 && <p>{terms.annualInterest}% annual interest · {terms.termMonths} months</p>}
              {terms?.royaltyRate > 0 && <p>{terms.royaltyRate}% royalty · cap {terms.royaltyCap.toLocaleString()}</p>}
            </div>
          </li>
        })}</ul>
      )}
      {offers.length > 0 && <p className="muted">Offer acceptance and settlement will be available in a later phase.</p>}
    </section>
  )
}

