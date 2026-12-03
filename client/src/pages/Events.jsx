import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ActionError, ArenaLink, formatDate, localDateTime, PageHeading, Resource, StatusTag } from '../components/ArenaUI.jsx'
import { initialPanel, panelPayload, SharkPanelForm } from '../components/SharkPanelForm.jsx'
import { useAction } from '../hooks/useAction.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'

const base = '/events'

export function HostEvents() {
  const state = useResource(base)
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Host workspace" title="My events"><ArenaLink to={base + '/new'} primary>Create event</ArenaLink></PageHeading>
      <Resource state={state} label="Loading your events…">{(events) => events.length
        ? <ul className="arena-list">{events.map((event) => (
          <li key={event._id}>
            <div><Link className="arena-title-link" to={base + '/' + event._id}>{event.title}</Link><p className="muted">{formatDate(event.startsAt)}</p></div>
            <StatusTag positive={event.status === 'live'}>{event.status}</StatusTag>
          </li>
        ))}</ul>
        : <p className="arena-message muted">No events yet. Create an event to set an investor panel and schedule pitches.</p>
      }</Resource>
    </section>
  )
}

function EventForm({ sharks, event }) {
  const [panel, setPanel] = useState(() => initialPanel(sharks, event?.panel))
  const navigate = useNavigate()
  const action = useAction()
  const url = event ? base + '/' + event._id : base

  function submit(formEvent) {
    formEvent.preventDefault()
    const fields = Object.fromEntries(new FormData(formEvent.currentTarget))
    action.run(async () => {
      const input = { ...fields, startsAt: new Date(fields.startsAt).toISOString(), panel: panelPayload(panel) }
      const response = event ? await api.patch(url, input) : await api.post(url, input)
      toast.success(event ? 'Event updated.' : 'Event created.')
      navigate(base + '/' + response.data.data._id)
    })
  }

  return (
    <form className="arena-form" onSubmit={submit}>
      <fieldset className="arena-field-grid" disabled={action.busy}>
        <label>Event name<input name="title" required maxLength={120} defaultValue={event?.title} /></label>
        <label>Local date and time<input type="datetime-local" name="startsAt" required defaultValue={localDateTime(event?.startsAt)} /></label>
        <label className="field-wide">Description<textarea name="description" rows={3} required maxLength={2000} defaultValue={event?.description ?? ''} /></label>
      </fieldset>
      {event?.status === 'live' && <p className="muted">Panel and budgets are locked while the event is live.</p>}
      <SharkPanelForm sharks={sharks} panel={panel} onChange={setPanel} disabled={action.busy || event?.status === 'live'} />
      <ActionError action={action} />
      <div className="actions">
        <button disabled={action.busy} className="button primary">{action.busy ? 'Saving…' : event ? 'Save event' : 'Create event'}</button>
        <ArenaLink to={url}>Cancel</ArenaLink>
      </div>
    </form>
  )
}

export function EventEditor() {
  const { eventId } = useParams()
  const state = useResource(eventId ? base + '/' + eventId : null)
  const sharks = useResource('/sharks')

  function editor(event) {
    return <Resource state={sharks} label="Loading investors…">{(items) => items.length >= 5
      ? <EventForm key={event?._id || 'create'} sharks={items} event={event} />
      : <p className="arena-message muted">No five-shark panel is available. Seed the fictional shark profiles to continue.</p>
    }</Resource>
  }

  return (
    <section className="arena-page">
      <PageHeading eyebrow="Host workspace" title={eventId ? 'Edit event' : 'Create event'} />
      {eventId
        ? <Resource state={state} label="Loading event…">{({ event }) => event.status === 'ended'
          ? <p className="arena-message muted">This event has ended.</p>
          : editor(event)}</Resource>
        : editor(null)}
    </section>
  )
}

function PitchQueue({ title, pitches, empty, event }) {
  return (
    <section className="arena-section">
      <h2>{title}</h2>
      {pitches.length ? <ul className="arena-list">{pitches.map((pitch) => (
        <li key={pitch._id}>
          <div>
            <Link className="arena-title-link" to={'/pitches/' + pitch._id}>{pitch.startupName || 'Startup pitch'}</Link>
            <p className="muted">{formatDate(pitch.scheduledAt)}</p>
          </div>
          <div className="actions">
            <StatusTag>{pitch.status === 'completed' ? 'Closed' : pitch.phase.toLowerCase().replace('_', ' ')}</StatusTag>
            {event.status !== 'ended' && pitch.phase === 'LOBBY' && pitch.status !== 'completed' &&
              <ArenaLink to={base + '/' + event._id + '/schedule/' + pitch._id}>Manage slot</ArenaLink>}
          </div>
        </li>
      ))}</ul> : <p className="muted">{empty}</p>}
    </section>
  )
}

export function EventDetails() {
  const { eventId } = useParams()
  const path = base + '/' + eventId
  const state = useResource(path)
  const leaderboard = useResource(path + '/leaderboard')
  const action = useAction()
  return (
    <section className="arena-page">
      <Resource state={state} label="Loading the event…">{({ event, pitches, joinUrl, qrCode }) => {
        const completed = (pitch) => pitch.phase === 'CLOSED' || pitch.status === 'completed'
        return <>
          <PageHeading eyebrow="Host workspace" title={event.title}>
            {event.status !== 'ended' && <>
              <ArenaLink to={path + '/edit'}>Edit event</ArenaLink>
              <ArenaLink to={path + '/schedule'} primary>Schedule pitch</ArenaLink>
            </>}
          </PageHeading>
          <div className="arena-event-overview">
            <section className="arena-message">
              <div className="actions"><StatusTag positive={event.status === 'live'}>{event.status}</StatusTag><span>{formatDate(event.startsAt)}</span></div>
              {event.description && <p>{event.description}</p>}
              {event.status !== 'ended' && <button className="button secondary small" disabled={action.busy}
                onClick={() => {
                  const status = event.status === 'draft' ? 'live' : 'ended'
                  if (status === 'ended' && !window.confirm('End this event and close audience access?')) return
                  action.run(async () => {
                    await api.patch(path + '/status', { status })
                    toast.success(status === 'live' ? 'Event is live.' : 'Event ended.')
                    state.refresh()
                  })
                }}>{action.busy ? 'Updating…' : event.status === 'draft' ? 'Open audience access' : 'End event'}</button>}
              <ActionError action={action} />
              <h2>Investor budgets</h2>
              <ul className="budget-list">{event.panel.map((entry) => (
                <li key={entry.shark}><span>{entry.name}</span><span>{entry.remainingBudget.toLocaleString()} available</span></li>
              ))}</ul>
            </section>
            <section className="arena-message audience-card">
              <h2>Audience access</h2>
              <img src={qrCode} width={148} height={148} alt={'QR code for audience event ' + event.code} />
              <strong className="event-code">{event.code}</strong>
              <a className="arena-title-link" href={joinUrl}>Open audience join link</a>
              <p className="muted">{event.status === 'live' ? 'Share the code or QR with your audience.' : 'Audience access is available while the event is live.'}</p>
            </section>
          </div>
          <PitchQueue title="Upcoming and in progress" pitches={pitches.filter((pitch) => !completed(pitch))} event={event} empty="No upcoming or active pitches." />
          <PitchQueue title="Completed pitches" pitches={pitches.filter(completed)} event={event} empty="No completed pitches yet." />
          {leaderboard.data?.entries?.length > 0 && (
            <section className="arena-section">
              <h2>Deal leaderboard</h2>
              <ul className="arena-list">
                {leaderboard.data.entries.map((entry, idx) => (
                  <li key={entry.pitchId}>
                    <span><strong>#{idx + 1} {entry.startupName}</strong> · {entry.outcome}</span>
                    <span className="muted">
                      {entry.valuation > 0 ? `Valuation ${entry.valuation.toLocaleString()} (${entry.equity}%)` : 'No deal'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      }}</Resource>
    </section>
  )
}

function ScheduleForm({ event, existing, choices }) {
  const navigate = useNavigate()
  const action = useAction()
  const path = base + '/' + event._id
  const collection = path + '/pitches'
  const target = existing ? collection + '/' + existing._id : collection
  return (
    <form className="arena-form" onSubmit={(formEvent) => {
      formEvent.preventDefault()
      const fields = Object.fromEntries(new FormData(formEvent.currentTarget))
      action.run(async () => {
        const data = { scheduledAt: new Date(fields.scheduledAt).toISOString() }
        if (existing) await api.patch(target, data)
        else await api.post(target, { ...data, startup: fields.startup })
        toast.success(existing ? 'Pitch slot updated.' : 'Pitch scheduled.')
        navigate(path)
      })
    }}>
      <p className="muted">Event starts {formatDate(event.startsAt)}. Choose a future local slot at or after the event start.</p>
      {existing ? <p>{existing.startupName || 'Scheduled startup'}</p>
        : <label>Confirmed startup<select name="startup" required disabled={action.busy}>
          <option value="">Select a startup</option>
          {choices.map((startup) => <option key={startup._id} value={startup._id}>{startup.name}{startup.sector ? ' · ' + startup.sector : ''}</option>)}
        </select></label>}
      <label>Local pitch time<input name="scheduledAt" type="datetime-local" min={localDateTime(event.startsAt)}
        defaultValue={localDateTime(existing?.scheduledAt)} required disabled={action.busy} /></label>
      {!existing && !choices.length && <p className="muted">No unscheduled, confirmed startups are available.</p>}
      <ActionError action={action} />
      <div className="actions">
        <button className="button primary" disabled={action.busy || (!existing && !choices.length)}>
          {action.busy ? 'Saving…' : existing ? 'Update slot' : 'Schedule pitch'}
        </button>
        <ArenaLink to={path}>Cancel</ArenaLink>
        {existing && <button className="button danger" type="button" disabled={action.busy} onClick={() => {
          if (!window.confirm('Remove this startup from the event schedule?')) return
          action.run(async () => {
            await api.delete(target)
            toast.success('Pitch removed from the schedule.')
            navigate(path)
          })
        }}>Remove from schedule</button>}
      </div>
    </form>
  )
}

export function PitchScheduling() {
  const { eventId, pitchId } = useParams()
  const path = base + '/' + eventId
  const state = useResource(path)
  const startups = useResource(pitchId ? null : path + '/eligible-startups')
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Event schedule" title={pitchId ? 'Manage pitch slot' : 'Schedule a pitch'}><ArenaLink to={path}>Event details</ArenaLink></PageHeading>
      <Resource state={state} label="Loading the schedule…">{({ event, pitches }) => {
        const existing = pitches.find((pitch) => pitch._id === pitchId && pitch.phase === 'LOBBY')
        if (event.status === 'ended' || (pitchId && !existing)) return <p className="arena-message muted">This schedule can no longer be changed.</p>
        if (existing) return <ScheduleForm event={event} existing={existing} />
        const scheduled = new Set(pitches.map(({ startup }) => startup))
        return <Resource state={startups} label="Loading confirmed startups…">{(choices) => (
          <ScheduleForm event={event} choices={choices.filter(({ _id }) => !scheduled.has(_id))} />
        )}</Resource>
      }}</Resource>
    </section>
  )
}

