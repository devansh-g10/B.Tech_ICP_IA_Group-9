import { useState } from 'react'
import { ActionError } from './ArenaUI.jsx'
import { useAction } from '../hooks/useAction.js'

const emojis = ['👏', '🔥', '❤️', '🤔', '💡']

export function FounderInput({ stage, connected, send }) {
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  const action = useAction((error) => error.message)
  const needsPitch = stage.phase === 'QNA' && !stage.question && !stage.transcript.length
  const needsAnswer = stage.phase === 'QNA' && Boolean(stage.question)
  const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

  if (!needsPitch && !needsAnswer) return null

  function toggleVoice() {
    if (!Speech || listening) return
    const recognition = new Speech()
    recognition.lang = 'en-IN'
    recognition.interimResults = false
    recognition.onresult = (event) => {
      const spoken = Array.from(event.results).map((r) => r[0].transcript).join(' ')
      setText((prev) => (prev ? prev + ' ' + spoken : spoken))
    }
    recognition.onend = () => setListening(false)
    recognition.onerror = () => setListening(false)
    setListening(true)
    recognition.start()
  }

  function submit(event) {
    event.preventDefault()
    action.run(async () => {
      if (needsAnswer) {
        await send('founder:answer', { questionId: stage.question.id, text })
      } else {
        await send('founder:pitch', { text })
      }
      setText('')
    })
  }

  return (
    <form className="arena-form" onSubmit={submit}>
      <label>
        {needsAnswer ? `Answer ${stage.question.shark}` : 'Deliver your opening pitch'}
        <textarea
          rows={4}
          required
          maxLength={6000}
          disabled={!connected || Boolean(stage.pausedAt) || action.busy}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <ActionError action={action} />
      <div className="actions">
        <button className="button primary" disabled={!connected || Boolean(stage.pausedAt) || action.busy || !text.trim()}>
          {action.busy ? 'Sending…' : needsAnswer ? 'Submit answer' : 'Start AI Q&A'}
        </button>
        {Speech && (
          <button type="button" className="button secondary small" disabled={!connected || Boolean(stage.pausedAt) || action.busy || listening} onClick={toggleVoice}>
            {listening ? 'Listening…' : 'Speak (Mic)'}
          </button>
        )}
      </div>
    </form>
  )
}

export function HostControls({ stage, connected, send }) {
  const [minutes, setMinutes] = useState(5)
  const [pollOpen, setPollOpen] = useState(false)
  const action = useAction((error) => error.message)
  const run = (name, payload = {}) => action.run(() => send(name, payload))

  function launchPoll(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const options = [form.get('opt1'), form.get('opt2'), form.get('opt3')].map((item) => String(item || '').trim()).filter(Boolean)
    run('host:launch-poll', { question: String(form.get('question') || ''), options }).then(() => setPollOpen(false))
  }

  return (
    <section className="stage-surface">
      <h2>Stage controls</h2>
      <div className="actions">
        {stage.phase === 'LOBBY' && (
          <button className="button primary small" disabled={!connected || action.busy} onClick={() => run('host:start')}>
            Start pitch
          </button>
        )}
        {stage.phase === 'PITCH' && (
          <button className="button primary small" disabled={!connected || action.busy} onClick={() => run('host:phase', { expectedPhase: 'PITCH', phase: 'QNA' })}>
            Move to Q&A
          </button>
        )}
        {['PITCH', 'QNA', 'OFFERS', 'NEGOTIATION'].includes(stage.phase) && (
          <button className="button secondary small" disabled={!connected || action.busy} onClick={() => run(stage.pausedAt ? 'host:resume' : 'host:pause')}>
            {stage.pausedAt ? 'Resume' : 'Pause'}
          </button>
        )}
        {stage.phase === 'QNA' && stage.question && (
          <>
            <button className="button secondary small" disabled={!connected || Boolean(stage.pausedAt) || action.busy}
              onClick={() => run('host:skip-shark', { questionId: stage.question.id })}>
              Skip question
            </button>
            <button className="button secondary small" disabled={!connected || Boolean(stage.pausedAt) || action.busy}
              onClick={() => run('host:finish-qna', { questionId: stage.question.id })}>
              Finish Q&A
            </button>
          </>
        )}
        <button className="button secondary small" disabled={!connected || action.busy}
          onClick={() => run('host:moderate', { muted: !stage.reactionsMuted })}>
          {stage.reactionsMuted ? 'Unmute reactions' : 'Mute reactions'}
        </button>
        {stage.mode === 'live' && !['LOBBY', 'CLOSED'].includes(stage.phase) && (
          <button className="button secondary small" disabled={!connected || action.busy} onClick={() => setPollOpen(!pollOpen)}>
            {pollOpen ? 'Close poll form' : 'Launch poll'}
          </button>
        )}
      </div>
      {['PITCH', 'QNA'].includes(stage.phase) && !stage.pausedAt && (
        <form className="actions stage-timer-form" onSubmit={(event) => { event.preventDefault(); run('host:timer', { minutes: Number(minutes) }) }}>
          <label>
            Timer (min)
            <input type="number" min={1} max={30} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
          </label>
          <button className="button secondary small" disabled={!connected || action.busy}>Set timer</button>
        </form>
      )}
      {pollOpen && (
        <form className="arena-form" onSubmit={launchPoll}>
          <label>Poll question<input name="question" required maxLength={240} /></label>
          <label>Option 1<input name="opt1" required maxLength={120} /></label>
          <label>Option 2<input name="opt2" required maxLength={120} /></label>
          <label>Option 3 (optional)<input name="opt3" maxLength={120} /></label>
          <button className="button primary small" disabled={!connected || action.busy}>Create poll</button>
        </form>
      )}
      <ActionError action={action} />
    </section>
  )
}

export function LiveVoting({ stage, role, connected, send }) {
  const action = useAction((error) => error.message)
  const isAudience = role === 'audience'
  const isHost = role === 'host'

  return (
    <section className="stage-surface">
      <h2>Audience pulse</h2>
      {isAudience && (
        <div className="actions">
          {emojis.map((emoji) => (
            <button key={emoji} type="button" className="button secondary small"
              disabled={!connected || stage.reactionsMuted || ['LOBBY', 'CLOSED'].includes(stage.phase) || action.busy}
              onClick={() => action.run(() => send('audience:react', { emoji }))}>
              {emoji}
            </button>
          ))}
        </div>
      )}
      {!stage.polls?.length && <p className="muted">No polls yet.</p>}
      {stage.polls?.map((poll) => {
        const total = poll.counts.reduce((sum, count) => sum + count, 0)
        const voted = stage.myVotes?.[poll.id]
        return (
          <article key={poll.id} className="stage-poll">
            <strong>{poll.question}</strong>
            {poll.options.map((label, index) => {
              const count = poll.counts[index] ?? 0
              return (
                <div key={label} className="stage-poll-option">
                  <div>
                    <span>{label}</span>
                    <span className="muted">{count}</span>
                  </div>
                  <progress max={Math.max(1, total)} value={count} />
                  {isAudience && poll.status === 'open' && voted == null && (
                    <button type="button" className="button secondary small" disabled={!connected || action.busy}
                      onClick={() => action.run(() => send('audience:vote', { pollId: poll.id, choice: index }))}>
                      Vote
                    </button>
                  )}
                </div>
              )
            })}
            {isHost && poll.status === 'open' && (
              <button type="button" className="button secondary small" disabled={!connected || action.busy}
                onClick={() => action.run(() => send('host:close-poll', { pollId: poll.id }))}>
                Close poll
              </button>
            )}
          </article>
        )
      })}
      <ActionError action={action} />
    </section>
  )
}
