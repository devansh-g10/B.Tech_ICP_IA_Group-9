import { useParams, useNavigate, Link } from 'react-router-dom'
import toast from 'react-hot-toast'
import { ActionError, ArenaLink, PageHeading, Resource, StatusTag } from '../components/ArenaUI.jsx'
import { profileFields, StartupForm } from '../components/StartupForm.jsx'
import { useAction } from '../hooks/useAction.js'
import { useResource } from '../hooks/useResource.js'
import { api } from '../services/api.js'

const base = '/startups'

export function MyStartups() {
  const startups = useResource(base)
  return (
    <section className="arena-page">
      <PageHeading eyebrow="Founder workspace" title="My startups">
        <ArenaLink to={base + '/new'} primary>Create startup</ArenaLink>
      </PageHeading>
      <Resource state={startups} label="Loading your startups…">{(items) =>
        items.length ? <ul className="arena-list">{items.map((item) => (
          <li key={item.id}>
            <div><Link className="arena-title-link" to={base + '/' + item.id}>{item.name}</Link>
              <p className="muted">{[item.industry, item.sector, item.stage].filter(Boolean).join(' · ') || 'Business profile'}</p>
            </div>
            <StatusTag positive={item.confirmationStatus === 'confirmed'}>{item.confirmationStatus}</StatusTag>
          </li>
        ))}</ul> : <p className="arena-message muted">You have no startups yet. Create a profile to prepare your first pitch.</p>
      }</Resource>
    </section>
  )
}

export function StartupEditor({ mode }) {
  const { startupId } = useParams()
  const path = startupId ? base + '/' + startupId : null
  const state = useResource(path)
  const navigate = useNavigate()
  const action = useAction()
  const review = mode === 'review'
  const title = review ? 'Review AI extraction' : path ? 'Edit startup' : 'Create startup'

  function form(profile) {
    return <StartupForm
      key={profile?.revision ?? 'new'}
      profile={profile}
      extracted={review ? profile?.extractedInfo : null}
      cancelTo={path || base}
      action={action}
      onSave={(fields) => action.run(async () => {
        const response = path
          ? await api.patch(path, { ...fields, revision: profile.revision })
          : await api.post(base, fields)
        toast.success('Startup draft saved.')
        navigate(base + '/' + response.data.data.id)
      })}
    />
  }

  return (
    <section className="arena-page">
      <PageHeading eyebrow="Startup profile" title={title} />
      {path ? <Resource state={state} label="Loading the startup…">{(profile) => <>
        {review && !profile.extractedInfo && <p className="arena-message muted">No extraction is available. Analyze the deck or enter information here manually.</p>}
        {form(profile)}
      </>}</Resource> : form(null)}
    </section>
  )
}

export function StartupDetails() {
  const { startupId } = useParams()
  const path = base + '/' + startupId
  const state = useResource(path)
  const action = useAction()
  const navigate = useNavigate()
  return (
    <section className="arena-page">
      <Resource state={state} label="Loading the startup…">{(profile) => <>
        <PageHeading eyebrow="Startup profile" title={profile.name}>
          <ArenaLink to={path + '/edit'}>Edit profile</ArenaLink>
          <ArenaLink to={path + '/deck'}>Pitch deck</ArenaLink>
        </PageHeading>
        <div className="arena-message review-summary">
          <StatusTag positive={profile.confirmationStatus === 'confirmed'}>{profile.confirmationStatus}</StatusTag>
          {profile.confirmationStatus === 'confirmed'
            ? <p>This startup is eligible for practice and host scheduling.</p>
            : <><p>Review the saved profile before confirming it. Hosts can see the name and categories of confirmed startups for scheduling.</p>
              <button className="button primary small" disabled={action.busy || !profile.summary} onClick={() => action.run(async () => {
                await api.post(path + '/confirm', { revision: profile.revision })
                toast.success('Startup confirmed.')
                state.refresh()
              })}>{action.busy ? 'Working…' : 'Confirm for pitching'}</button></>}
        </div>
        <ActionError action={action} />
        <dl className="arena-facts">
          {profileFields.filter(({ name }) => name !== 'name').map(({ label, name, multiline }) => (
            <div key={name} className={multiline ? 'field-wide' : ''}>
              <dt>{label}</dt><dd>{profile[name] ?? 'Not provided'}</dd>
            </div>
          ))}
        </dl>
        <div className="actions">
          <ArenaLink to={base}>My startups</ArenaLink>
          {profile.extractedInfo && <ArenaLink to={path + '/review'}>Review extraction</ArenaLink>}
          <button className="button danger" disabled={action.busy} onClick={() => {
            if (!window.confirm('Delete this startup and remove access to its deck? Past pitch records are retained.')) return
            action.run(async () => {
              await api.delete(path)
              toast.success('Startup deleted.')
              navigate(base)
            })
          }}>Delete startup</button>
        </div>
      </>}</Resource>
    </section>
  )
}

export function PitchDeck() {
  const { startupId } = useParams()
  const path = base + '/' + startupId
  const state = useResource(path)
  const action = useAction()
  const navigate = useNavigate()

  return (
    <section className="arena-page">
      <PageHeading eyebrow="Startup profile" title="Pitch deck">
        <ArenaLink to={path}>Startup details</ArenaLink>
        <ArenaLink to={path + '/edit'}>Enter details manually</ArenaLink>
      </PageHeading>
      <Resource state={state} label="Loading deck status…">{(profile) => <>
        <form className="arena-form" onSubmit={(event) => {
          event.preventDefault()
          const body = new FormData(event.currentTarget)
          action.run(async () => {
            if (body.get('deck').size > 15 * 1024 * 1024) throw new Error('The PDF must be 15 MB or smaller.')
            await api.post(path + '/deck', body, { timeout: 45000 })
            toast.success('Private deck uploaded.')
            state.refresh()
          })
        }}>
          <p className="muted">Select a text-based PDF up to 15 MB. {profile.pitchDeckUrl && 'Uploading replaces the current deck and clears its extraction.'}</p>
          <label>PDF file<input name="deck" type="file" accept="application/pdf,.pdf" required disabled={action.busy} /></label>
          <div className="actions">
            <button className="button secondary" disabled={action.busy}>{profile.pitchDeckUrl ? 'Replace deck' : 'Upload deck'}</button>
            {profile.pitchDeckUrl && <a className="arena-title-link" href={profile.pitchDeckUrl}>Download {profile.deckFilename}</a>}
          </div>
        </form>
        {profile.pitchDeckUrl && <div className="arena-message deck-analysis">
          <h2>Analyze with Gemini</h2>
          <p className="muted">Analysis sends selectable PDF text to Gemini. Review the returned business information before confirming your profile.</p>
          <div className="actions">
            <button className="button primary" disabled={action.busy} onClick={() => action.run(async () => {
              await api.post(path + '/deck/analyze', {}, { timeout: 55000 })
              toast.success('Deck analyzed. Review the suggested values.')
              navigate(path + '/review')
            })}>{profile.extractedInfo ? 'Analyze again' : 'Analyze deck'}</button>
            {profile.extractedInfo && <ArenaLink to={path + '/review'}>Review existing extraction</ArenaLink>}
          </div>
        </div>}
        {action.busy && <p className="muted" role="status">Processing the deck. This may take a moment.</p>}
        <ActionError action={action} />
      </>}</Resource>
    </section>
  )
}

