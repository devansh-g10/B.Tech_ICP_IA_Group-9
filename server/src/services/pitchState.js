import { offerFitsPanel, validateProposals } from '../ai/agents/offers.js'
import { Event, Pitch } from '../models/index.js'
import { ApiError } from '../utils/http.js'

const legal = {
  LOBBY: ['PITCH'],
  PITCH: ['QNA'],
  QNA: ['OFFERS'],
  OFFERS: ['NEGOTIATION', 'NO_DEAL'],
  NEGOTIATION: ['DEAL', 'NO_DEAL'],
  DEAL: ['CLOSED'],
  NO_DEAL: ['CLOSED'],
  CLOSED: [],
}
const minutes = { PITCH: 5, QNA: 10, OFFERS: 5, NEGOTIATION: 10 }

export function nextPitchState(pitch, expectedPhase, phase, now = new Date()) {
  if (pitch.phase !== expectedPhase) throw new ApiError(409, 'STALE_PHASE', 'The pitch moved to another phase. Refresh and try again.')
  if (!legal[pitch.phase]?.includes(phase)) {
    throw new ApiError(409, 'ILLEGAL_PHASE', 'That pitch phase transition is unavailable.')
  }
  const validOffers = pitch.offers.filter((offer) => offerFitsPanel(offer, pitch.panel))
  if (phase === 'NEGOTIATION' && !validOffers.some(({ status }) => status === 'offered')) {
    throw new ApiError(409, 'NO_VALID_OFFERS', 'There are no valid offers to negotiate.')
  }
  if (pitch.phase === 'OFFERS' && phase === 'NO_DEAL' && validOffers.some(({ status }) => status === 'offered')) {
    throw new ApiError(409, 'VALID_OFFERS_AVAILABLE', 'Review the remaining offers in negotiation.')
  }
  const accepted = validOffers.filter(({ status }) => status === 'accepted')
  if (phase === 'DEAL' && accepted.length !== 1) throw new ApiError(409, 'NO_ACCEPTED_OFFER', 'A deal requires one accepted offer.')
  if (phase === 'NO_DEAL' && accepted.length) throw new ApiError(409, 'ACCEPTED_OFFER_EXISTS', 'An offer has already been accepted.')
  const update = {
    phase,
    phaseStartedAt: now,
    deadlineAt: minutes[phase] ? new Date(now.getTime() + minutes[phase] * 60000) : null,
    status: phase === 'CLOSED' ? 'completed' : 'active',
  }
  if (phase === 'DEAL') update.finalOutcome = { type: phase, offer: accepted[0]._id, at: now }
  if (phase === 'NO_DEAL') update.finalOutcome = { type: phase, at: now }
  if (phase === 'CLOSED') update.closedAt = now
  return update
}

export async function advancePitch(pitch, expectedPhase, phase, panel) {
  const update = nextPitchState(pitch, expectedPhase, phase)
  if (panel) update.panel = panel
  const match = pitch.$isDefault('phase') ? { phase: { $exists: false } } : { phase: expectedPhase }
  const updated = await Pitch.findOneAndUpdate(
    { _id: pitch.id, updatedAt: pitch.updatedAt, ...match }, { $set: update }, { returnDocument: 'after', runValidators: true },
  )
  if (!updated) throw new ApiError(409, 'STALE_PHASE', 'The pitch moved to another phase. Refresh and try again.')
  return updated
}


export async function applyAiResult(pitchId, values, tokenUsage) {
  const pitch = await Pitch.findOne({ _id: pitchId, phase: 'QNA' })
  if (!pitch) return
  const live = pitch.event ? await Event.findOne({ _id: pitch.event, status: 'live' }).select('panel') : null
  if (pitch.mode === 'live' && !live) throw new ApiError(409, 'EVENT_NOT_LIVE', 'The event ended before the panel completed.')
  const panel = (live ?? pitch).panel.map(({ shark, remainingBudget }) => ({ sharkId: String(shark), remainingBudget }))
  const offers = validateProposals(values.decisions, panel)
  const update = nextPitchState(pitch, 'QNA', 'OFFERS')
  const entries = [{ speaker: 'Founder', text: values.founderPitch, at: pitch.phaseStartedAt }]
  for (const turn of values.turns) {
    entries.push({ speaker: turn.shark, text: turn.text, at: turn.at ?? update.phaseStartedAt })
    if (turn.answer) entries.push({ speaker: 'Founder', text: turn.answer, at: turn.answerAt ?? update.phaseStartedAt })
  }
  const saved = await Pitch.findOneAndUpdate(
    { _id: pitchId, phase: 'QNA', updatedAt: pitch.updatedAt },
    { $set: { ...update, offers, tokenUsage, aiFeedback: values.feedback }, $push: { transcript: { $each: entries } } },
    { returnDocument: 'after', runValidators: true },
  )
  if (!saved) throw new ApiError(409, 'STALE_PHASE', 'The pitch changed before AI results were saved. Retry recovery.')
}
