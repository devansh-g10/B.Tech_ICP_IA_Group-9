import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Radio, Timer, UsersRound } from 'lucide-react'
import { ArenaLink } from '../components/ArenaUI.jsx'
import { FounderInput, HostControls, LiveVoting } from '../components/StageControls.jsx'
import { StageOffers } from '../components/StageOffers.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { useLiveStage } from '../hooks/useLiveStage.js'
import portrait from '../assets/stage-investors.png'

const labels = { LOBBY: 'Lobby', PITCH: 'Founder pitch', QNA: 'Q&A', OFFERS: 'Offers', NEGOTIATION: 'Negotiation', DEAL: 'Deal', NO_DEAL: 'No deal', CLOSED: 'Closed' }
const portraits = ['0%', '25%', '50%', '75%', '100%']

function StageScreen({ pitchId, audience }) {
  const { user } = useAuth()
  const role = audience ? 'audience' : user?.role
  const live = useLiveStage(pitchId, audience)
  const [voiceOn, setVoiceOn] = useState(false)
  const [clock, setClock] = useState({ now: Date.now(), offset: 0 })
  const serverTime = live.stage?.serverTime
  const lastSpeakerText = live.stage?.question ? `${live.stage.question.shark}:${live.stage.question.text}` : ''
  useEffect(() => {
    if (!voiceOn || !lastSpeakerText || typeof window === 'undefined' || !window.speechSynthesis) return
    const [speaker, ...rest] = lastSpeakerText.split(':')
    const utterance = new SpeechSynthesisUtterance(rest.join(':'))
    utterance.pitch = { Vikram: 0.85, Kabir: 0.9, Arjun: 0.95, Meher: 1.15, Naina: 1.2 }[speaker] ?? 1
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(utterance)
  }, [voiceOn, lastSpeakerText])
  useEffect(() => {
    if (!serverTime) return
    setClock({ now: Date.now(), offset: new Date(serverTime).getTime() - Date.now() })
  }, [serverTime])
  useEffect(() => {
    const timer = setInterval(() => setClock((current) => ({ ...current, now: Date.now() })), 250)
    return () => clearInterval(timer)
  }, [])
  const stage = live.stage
  const back = (audience ? '/join/pitches/' : '/pitches/') + pitchId
  if (!stage) return <div className="shell arena-page public-arena-page">
    <p role="status">{live.error || 'Connecting to the live arena…'}</p>
    <div className="actions">
      <ArenaLink to={back}>Back to pitch lobby</ArenaLink>
      {role !== 'audience' && ['DEAL', 'NO_DEAL', 'CLOSED'].includes(stage.phase) && (
        <ArenaLink to={'/pitches/' + pitchId + '/scorecard'} primary>View scorecard</ArenaLink>
      )}
    </div>
  </div>

  const now = new Date(stage.pausedAt ?? clock.now + clock.offset).getTime()
  const seconds = stage.deadlineAt ? Math.max(0, Math.ceil((new Date(stage.deadlineAt).getTime() - now) / 1000)) : null
  const displayTime = seconds == null ? '—' : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  const deck = { ...live, role }
  return <div className="shell live-stage public-arena-page">
    <header className="stage-masthead">
      <div>
        <p className="eyeline">
          {stage.demo ? 'Scripted demo mode' : stage.mode === 'practice' ? `Practice arena · ${stage.difficulty ?? 'standard'}` : 'Live investment arena'}
        </p>
        <h1>{stage.title || 'Startup pitch'}</h1>
      </div>
      <div className="stage-metrics">
        <span><Radio size={16} aria-hidden /> {live.connected ? labels[stage.phase] : 'Disconnected'}</span>
        <span><Timer size={16} aria-hidden /> {displayTime}{stage.pausedAt ? ' · Paused' : ''}</span>
        {stage.mode === 'live' && <span><UsersRound size={16} aria-hidden /> {stage.audienceCount ?? 0} watching</span>}
        <button type="button" className="button secondary small" onClick={() => setVoiceOn((v) => !v)}>
          {voiceOn ? 'Voice: On' : 'Voice: Off'}
        </button>
      </div>
    </header>
    {live.error && <p className="form-error" role="alert">{live.error}</p>}
    <section aria-label="Investor panel" className="stage-panel">
      {stage.panel.map((shark) => {
        const speaking = stage.speaking === shark.name && !stage.pausedAt
        return <motion.article key={shark.id} className={speaking ? 'stage-shark stage-shark-speaking' : 'stage-shark'}
          animate={{ y: speaking ? -5 : 0 }}>
          <div className="stage-portrait" aria-hidden="true" style={{
            backgroundImage: 'url("' + portrait + '")', backgroundPosition: (portraits[shark.portrait] ?? '50%') + ' 11%',
          }} />
          <h2>{shark.name}</h2>
          <p>{shark.specialty}</p>
          <p className="muted">{shark.personality}</p>
          {speaking && <span className="arena-tag positive">Speaking</span>}
        </motion.article>
      })}
    </section>
    <AnimatePresence>
      {stage.outcome && (() => {
        const dealOffer = stage.outcome.offer ? stage.offers.find((o) => o._id === stage.outcome.offer) : null
        return <motion.section className={stage.outcome.type === 'DEAL' ? 'stage-outcome stage-deal' : 'stage-outcome'}
          initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} key={stage.outcome.type}>
          <span className="eyeline">Final outcome</span><h2>{labels[stage.outcome.type]}</h2>
          {dealOffer && (
            <p className="muted">
              {dealOffer.amount.toLocaleString()} for {dealOffer.equity}% equity
              {dealOffer.calculations?.postMoney ? ` · Post-money ${dealOffer.calculations.postMoney.toLocaleString()}` : ''}
            </p>
          )}
        </motion.section>
      })()}
      {live.reaction && <motion.div key={live.reaction.id} className="stage-reaction" aria-hidden="true"
        initial={{ opacity: 0, y: 16 }} animate={{ opacity: [0, 1, 0], y: -50 }} transition={{ duration: 1.4 }}>
        {live.reaction.emoji}
      </motion.div>}
    </AnimatePresence>
    <div className="stage-grid">
      <div className="stage-column">
        {(role === 'host' || (role === 'founder' && stage.mode === 'practice')) && <HostControls {...deck} />}
        <section className="stage-surface">
          <h2>Live transcript</h2>
          <div className="stage-transcript" role="log" aria-label="Pitch transcript">
            {!stage.transcript.length && !live.stream && <p className="muted">Waiting for the founder’s pitch.</p>}
            {stage.transcript.map((entry) => <article key={entry._id}><strong>{entry.speaker}</strong><p>{entry.text}</p></article>)}
            {live.stream && !stage.transcript.some(({ _id }) => _id === live.stream.id) &&
              <article><strong>{live.stream.speaker}</strong><p>{live.stream.text}</p></article>}
          </div>
          {role === 'founder' && <FounderInput {...deck} />}
        </section>
        {role === 'founder' && stage.feedback && <section className="stage-surface">
          <h2>Panel feedback</h2><p>{stage.feedback.summary}</p>
          <ul>{stage.feedback.improvements.map((item) => <li key={item}>{item}</li>)}</ul>
        </section>}
      </div>
      <div className="stage-column">
        <StageOffers {...deck} now={now} />
        <LiveVoting {...deck} />
      </div>
    </div>
    <div className="actions">
      <ArenaLink to={back}>Back to pitch lobby</ArenaLink>
      {role !== 'audience' && ['DEAL', 'NO_DEAL', 'CLOSED'].includes(stage.phase) && (
        <ArenaLink to={'/pitches/' + pitchId + '/scorecard'} primary>View scorecard</ArenaLink>
      )}
    </div>
  </div>
}

export default function LiveStage({ audience = false }) {
  const { pitchId } = useParams()
  return <StageScreen key={pitchId + ':' + audience} pitchId={pitchId} audience={audience} />
}

