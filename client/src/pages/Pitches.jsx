import { lazy, Suspense, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ActionError, ArenaLink, formatDate, PageHeading, Resource, StatusTag } from '../components/ArenaUI.jsx'
import { initialPanel, panelPayload, SharkPanelForm } from '../components/SharkPanelForm.jsx'
import { useAction } from '../hooks/useAction.js'
import { useAuth } from '../hooks/useAuth.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'

const PitchAiPanel = lazy(() => import('../components/PitchAiPanel.jsx').then((module) => ({ default: module.PitchAiPanel })))
const PitchOffers = lazy(() => import('../components/PitchAiPanel.jsx').then((module) => ({ default: module.PitchOffers })))

const labels = {
  LOBBY: 'Lobby', PITCH: 'Pitch', QNA: 'Q&A', OFFERS: 'Offers',
  NEGOTIATION: 'Negotiation', DEAL: 'Deal', NO_DEAL: 'No deal', CLOSED: 'Closed',
}

export function PitchList({ pitches, audience = false }) {
  if (!pitches.length) return <p className="arena-message muted">No pitches are available yet.</p>
  return (
    <ul className="arena-list">{pitches.map((pitch) => (
      <li key={pitch._id}>
        <div>
          <Link className="arena-title-link" to={(audience ? '/join/pitches/' : '/pitches/') + pitch._id}>
            {pitch.startupName || 'Startup pitch'}
          </Link>
          <p className="muted">{pitch.mode === 'practice' ? 'Practice pitch' : formatDate(pitch.scheduledAt)}</p>
        </div>
        <StatusTag>{labels[pitch.phase]}</StatusTag>
      </li>
    ))}</ul>
  )
}

export function FounderPitches() {
  const state = useResource('/pitches')
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Founder workspace" title="My pitches"><ArenaLink to="/pitches/practice" primary>Set up practice</ArenaLink></PageHeading>
      <Resource state={state} label="Loading your pitches…">{(pitches) => <PitchList pitches={pitches} />}</Resource>
    </section>
  )
}

function PracticeForm({ sharks, startups }) {
  const [params] = useSearchParams()
  const selected = startups.find(item => item.id === params.get('startup'))
  const [panel, setPanel] = useState(() => initialPanel(sharks))
  const action = useAction()
  const navigate = useNavigate()
  return (
    <form className="arena-form" onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const startup = form.get('startup')
      const difficulty = form.get('difficulty') || 'standard'
      action.run(async () => {
        const { data } = await api.post('/pitches/practice', { startup, difficulty, panel: panelPayload(panel) })
        toast.success('Practice lobby created.')
        navigate('/pitches/' + data.data._id)
      })
    }}>
      <p className="muted">Practice uses its own simulated shark budgets. Only you can open this lobby.</p>
      <div className="arena-field-grid">
        <label>Confirmed startup<select name="startup" defaultValue={selected?.id ?? ''} required disabled={action.busy}>
          <option value="">Select a startup</option>{startups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Panel difficulty<select name="difficulty" defaultValue="standard" disabled={action.busy}>
          <option value="friendly">Friendly — supportive angel hints</option>
          <option value="standard">Standard — realistic Shark Tank grill</option>
          <option value="brutal">Brutal — strict margins &lt; 6x multiples</option>
        </select></label>
      </div>
      <SharkPanelForm sharks={sharks} panel={panel} onChange={setPanel} disabled={action.busy} />
      <ActionError action={action} />
      <button className="button primary" disabled={action.busy}>{action.busy ? 'Creating lobby…' : 'Create practice lobby'}</button>
    </form>
  )
}

export function PracticePitchSetup() {
  const startups = useResource('/startups')
  const sharks = useResource('/sharks')
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Founder workspace" title="Set up a practice pitch"><ArenaLink to="/pitches">My pitches</ArenaLink></PageHeading>
      <Resource state={startups} label="Loading confirmed startups…">{(items) => {
        const confirmed = items.filter(({ confirmationStatus }) => confirmationStatus === 'confirmed')
        if (!confirmed.length) return <div className="arena-message"><p>Confirm a startup profile to start a practice pitch.</p><ArenaLink to="/startups">My startups</ArenaLink></div>
        return <Resource state={sharks} label="Loading the investor panel…">{(entries) => entries.length < 5
          ? <p className="arena-message muted">Seed the five fictional sharks to set up practice.</p>
          : <PracticeForm startups={confirmed} sharks={entries} />
        }</Resource>
      }}</Resource>
    </section>
  )
}

const nextAction = {
  LOBBY: ['PITCH', 'Start pitch'],
  PITCH: ['QNA', 'Move to Q&A'],
  OFFERS: ['NO_DEAL', 'Continue with no deal'],
  DEAL: ['CLOSED', 'Close pitch'],
  NO_DEAL: ['CLOSED', 'Close pitch'],
}

export function PitchLobby({ audience = false }) {
  const { pitchId } = useParams()
  const { user } = useAuth()
  const path = (audience ? '/audience/pitches/' : '/pitches/') + pitchId
  const state = useResource(path)
  const action = useAction()
  return (
    <section className={audience ? 'shell arena-page public-arena-page' : 'arena-page'}>
      <Resource state={state} label="Loading pitch lobby…">{(pitch) => {
        const mayAdvance = !audience && (user?.role === 'host' || pitch.mode === 'practice')
        const next = mayAdvance && !(pitch.phase === 'OFFERS' && pitch.offers?.length) && nextAction[pitch.phase]
        const showAi = !audience && ['QNA', 'OFFERS', 'NEGOTIATION', 'DEAL', 'NO_DEAL', 'CLOSED'].includes(pitch.phase)
        function transition(phase) {
          action.run(async () => {
            await api.patch(path + '/phase', { expectedPhase: pitch.phase, phase })
            toast.success('Pitch moved to ' + labels[phase] + '.')
            state.refresh()
          })
        }
        const back = audience ? '/join' : user?.role === 'host' ? '/events/' + pitch.event : '/pitches'
        return <>
          <PageHeading eyebrow={pitch.mode === 'practice' ? 'Practice pitch' : 'Pitch lobby'} title={pitch.startupName || 'Startup pitch'}>
            <ArenaLink to={(audience ? '/join/pitches/' : '/pitches/') + pitchId + '/stage'} primary>Open live stage</ArenaLink>
            {!audience && ['DEAL', 'NO_DEAL', 'CLOSED'].includes(pitch.phase) && (
              <ArenaLink to={'/pitches/' + pitchId + '/scorecard'}>Scorecard</ArenaLink>
            )}
            <button className="button secondary" disabled={action.busy} onClick={state.refresh}>Refresh phase</button>
            <ArenaLink to={back}>{audience ? 'Audience lobby' : user?.role === 'host' ? 'Event details' : 'My pitches'}</ArenaLink>
          </PageHeading>
          <div className="arena-message pitch-phase">
            <h2>Current phase</h2>
            <div className="actions">
              <StatusTag positive={pitch.phase === 'PITCH'}>{labels[pitch.phase]}</StatusTag>
              {pitch.mode === 'practice' && pitch.difficulty && <StatusTag>{pitch.difficulty} mode</StatusTag>}
            </div>
            {pitch.scheduledAt && <p>Scheduled {formatDate(pitch.scheduledAt)}</p>}
            {pitch.deadlineAt && <p>Phase deadline {formatDate(pitch.deadlineAt)}</p>}
            {!audience && pitch.finalOutcome && <p>Final outcome · {labels[pitch.finalOutcome.type]}</p>}
            {next && <button className="button primary" disabled={action.busy} onClick={() => transition(next[0])}>{action.busy ? 'Advancing…' : next[1]}</button>}
            <ActionError action={action} />
          </div>
          <Suspense fallback={<p className="muted" role="status">Loading investor tools…</p>}>
          {showAi && <PitchAiPanel pitch={pitch} path={path} user={user}
            onPhaseChange={state.refresh} onContinueManually={() => transition('OFFERS')} />}
          {!audience && pitch.phase === 'OFFERS' && <PitchOffers offers={pitch.offers} panel={pitch.panel} />}
          </Suspense>
          <section className="arena-section">
            <h2>Investor panel</h2>
            {pitch.panel.length ? <ul className="arena-list">{pitch.panel.map((entry) => (
              <li key={entry.shark ?? entry.name}><span>{entry.name}</span>
                {!audience && <span className="muted">{entry.remainingBudget.toLocaleString()} available</span>}
              </li>
            ))}</ul> : <p className="muted">No investor panel has been saved for this pitch.</p>}

          </section>
        </>
      }}</Resource>
    </section>
  )
}

