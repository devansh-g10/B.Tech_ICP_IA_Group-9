import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ActionError, PageHeading, Resource } from '../components/ArenaUI.jsx'
import { useAction } from '../hooks/useAction.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'
import { PitchList } from './Pitches.jsx'

export function AudienceJoin() {
  const [params] = useSearchParams()
  const code = params.get('code') || ''
  const [joined, setJoined] = useState(!code)
  const [joinedTitle, setJoinedTitle] = useState('')
  const session = useResource(joined ? '/audience/session' : null)
  const action = useAction()
  const showSession = joined && session.error?.response?.status !== 401

  function join(event) {
    event.preventDefault()
    const enteredCode = new FormData(event.currentTarget).get('code')
    action.run(async () => {
      const { data } = await api.post('/audience/join', { code: enteredCode })
      setJoinedTitle(data.data.event.title)
      setJoined(true)
      session.refresh()
    })
  }

  return (
    <div className={showSession ? "shell audience-layout has-session" : "shell audience-layout"}>
      <section className="form-shell">
        <h1>Join an event</h1>
        <p className="muted">Enter your host’s code to open the event lobby.</p>
        <form onSubmit={join}>
          <label>Event code<input key={code} defaultValue={code.toUpperCase()} name="code" required autoCapitalize="characters"
            autoComplete="off" placeholder="e.g. ARENA4" pattern="[A-Za-z0-9]{4,12}" /></label>
          <ActionError action={action} />
          {joinedTitle && <p className="form-success" role="status">Joined {joinedTitle}.</p>}
          <button className="button primary" disabled={action.busy}>{action.busy ? 'Joining…' : 'Join event'}</button>
        </form>
      </section>
      {showSession && (
        <section className="arena-page">
          <Resource state={session} label="Checking for an active event…">{({ event, pitches }) => <>
            <PageHeading eyebrow="Audience lobby" title={event.title}>
              <button className="button secondary small" onClick={session.refresh}>Refresh schedule</button>
            </PageHeading>
            <PitchList pitches={pitches} audience />
          </>}</Resource>
        </section>
      )}
    </div>
  )
}

