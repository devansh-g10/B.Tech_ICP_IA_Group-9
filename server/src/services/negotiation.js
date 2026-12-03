import mongoose from 'mongoose'
import { z } from 'zod'
import { offer as termsSchema } from '../ai/schemas/investor.js'
import { Event, Pitch, Startup } from '../models/index.js'
import { ApiError } from '../utils/http.js'
import { moderateInput } from '../ai/guardrails/content.js'
import { normalizedTerms, planInvestment } from './finance.js'
import { nextPitchState } from './pitchState.js'

const common = {
  offerId: z.string().regex(/^[a-f0-9]{24}$/),
  version: z.number().int().min(0),
  requestId: z.uuid(),
}
export const offerResponse = z.discriminatedUnion('action', [
  z.strictObject({ ...common, action: z.enum(['accept', 'reject', 'withdraw']) }),
  z.strictObject({ ...common, action: z.literal('counter'), terms: termsSchema, message: z.string().trim().min(1).max(500) }),
])

const conflict = (code, message) => new ApiError(409, code, message)
const traceAction = (actor, label, text) => ({ speaker: actor, text: label + ': ' + text, at: new Date() })

async function load(pitchId, session) {
  const pitch = await Pitch.findById(pitchId).select('+offerActions').session(session ?? null)
  if (!pitch) throw new ApiError(404, 'PITCH_NOT_FOUND', 'Pitch not found.')
  return pitch
}

async function offerContext(pitch, session) {
  const event = pitch.mode === 'live'
    ? await Event.findOne({ _id: pitch.event, status: 'live' }).session(session ?? null) : null
  if (pitch.mode === 'live' && !event) throw conflict('EVENT_NOT_LIVE', 'The event is no longer live.')
  const startup = await Startup.findById(pitch.startup).select('monthlyRevenue currency').session(session ?? null).lean()
  const currency = pitch.offerCurrency || startup?.currency || event?.budgetCurrency || null
  if (event?.budgetCurrency && currency && event.budgetCurrency !== currency) {
    throw conflict('CURRENCY_MISMATCH', 'The offer currency must match the event budget currency.')
  }
  return { event, startup: startup ?? {}, currency, panel: (event ?? pitch).panel }
}

function assertOffer(pitch, input) {
  const offer = pitch.offers.id(input.offerId)
  if (!offer) throw new ApiError(404, 'OFFER_NOT_FOUND', 'Offer not found.')
  if (offer.status !== 'offered') throw conflict('OFFER_INACTIVE', 'The offer is ' + offer.status + '.')
  if (offer.expiresAt && offer.expiresAt <= new Date()) throw conflict('OFFER_EXPIRED', 'This offer has expired.')
  if (pitch.deadlineAt && pitch.deadlineAt <= new Date()) throw conflict('OFFER_EXPIRED', 'The negotiation deadline has passed.')
  if ((offer.version ?? 0) !== input.version) throw conflict('OFFER_CHANGED', 'The offer changed. Refresh and try again.')
  if (!['OFFERS', 'NEGOTIATION'].includes(pitch.phase)) throw conflict('OFFER_WRONG_PHASE', 'This pitch is no longer accepting offer responses.')
  if (pitch.pausedAt) throw conflict('STAGE_PAUSED', 'The host has paused the stage.')
  return offer
}

function existingAction(pitch, actor, input) {
  const item = pitch.offerActions.find((row) => row.id === input.requestId)
  if (item && (item.actor !== actor || item.action !== input.action || item.offerId !== input.offerId ||
      item.fingerprint !== JSON.stringify(input))) throw conflict('IDEMPOTENCY_CONFLICT', 'This request ID was already used for another action.')
  return item
}

function remember(pitch, actor, input, result) {
  pitch.offerActions.push({ id: input.requestId, actor, action: input.action, offerId: input.offerId,
    fingerprint: JSON.stringify(input), result })
}

function applyBudget(panel, plan) {
  for (const entry of panel) {
    const key = String(entry.shark)
    if (plan.remaining.has(key)) entry.remainingBudget = plan.remaining.get(key)
  }
}

function termsForParent(terms, parent) {
  const previous = normalizedTerms(parent).partners.map(({ sharkId }) => sharkId).sort()
  const proposed = terms.partners.map(({ sharkId }) => sharkId).sort()
  if (JSON.stringify(previous) !== JSON.stringify(proposed)) {
    throw new ApiError(422, 'JOINT_PANEL_CHANGED', 'A counterproposal must keep the original investor group.')
  }
}

async function settle(pitchId, actor, input, env, counter) {
  try {
    return await mongoose.connection.transaction(async (session) => {
      const pitch = await load(pitchId, session)
      const prior = existingAction(pitch, actor, input)
      if (prior?.result && prior.result.status !== 'pending') return prior.result
      const offer = assertOffer(pitch, input)
      const { event, startup, currency, panel } = await offerContext(pitch, session)
      const terms = counter ?? normalizedTerms(offer)
      const plan = planInvestment({ terms, sharkId: String(offer.shark), panel, startup,
        minimumOwnership: env.FOUNDER_MIN_OWNERSHIP })
      if (counter) {
        offer.terms = terms
        offer.amount = terms.amount
        offer.equity = terms.equity
      }
      offer.calculations = plan.calculations
      offer.status = 'accepted'
      offer.version += 1
      for (const other of pitch.offers) {
        if (other.id !== offer.id && other.status === 'offered') {
          other.status = 'withdrawn'
          other.version += 1
          pitch.negotiationHistory.push(traceAction('Arena', 'Withdrawn after final deal', other.id))
        }
      }
      applyBudget(pitch.panel, plan)
      if (event) {
        applyBudget(event.panel, plan)
        if (!event.budgetCurrency && currency) event.budgetCurrency = currency
        await event.save({ session })
      }
      // An OFFERS acceptance closes the real deal in the same transaction as the
      // intermediate negotiation state and the budget changes.
      if (pitch.phase === 'OFFERS') pitch.phase = 'NEGOTIATION'
      const at = new Date()
      pitch.set({ phase: 'DEAL', phaseStartedAt: at, deadlineAt: null, status: 'active', offerCurrency: currency,
        finalOutcome: { type: 'DEAL', offer: offer._id, at } })
      const result = { status: 'accepted', offerId: offer.id, version: offer.version, calculations: plan.calculations }
      pitch.negotiationHistory.push({ ...traceAction(counter ? 'Investor panel' : 'Founder', 'Deal accepted', offer.id), details: { offerId: offer.id, version: offer.version, terms, calculations: plan.calculations } })
      if (prior) {
        prior.result = result
        pitch.markModified('offerActions')
      } else remember(pitch, actor, input, result)
      await pitch.save({ session })
      return result
    })
  } catch (error) {
    if (error.code === 20 || error.codeName === 'IllegalOperation') {
      throw new ApiError(503, 'TRANSACTIONS_REQUIRED', 'Deal settlement requires MongoDB replica-set or Atlas transactions.')
    }
    throw error
  }
}

export async function respondToOffer(pitchId, user, raw, { env, engine }) {
  const parsed = offerResponse.safeParse(raw)
  if (!parsed.success) throw new ApiError(400, 'INVALID_OFFER_RESPONSE', 'Check the offer ID, version, request ID, and financing terms.')
  const input = parsed.data
  if (input.action === 'withdraw' ? user.role !== 'host' : user.role !== 'founder') {
    throw new ApiError(403, 'OFFER_FORBIDDEN', 'Your role cannot perform this offer action.')
  }
  let pitch = await load(pitchId)
  const prior = existingAction(pitch, user.id, input)
  if (prior?.result && prior.result.status !== 'pending') return prior.result
  let offer = assertOffer(pitch, input)
  if (input.action === 'accept') return settle(pitchId, user.id, input, env)
  if (input.action !== 'counter') {
    await offerContext(pitch)
    offer.status = input.action === 'reject' ? 'declined' : 'withdrawn'
    offer.version += 1
    const result = { status: offer.status, offerId: offer.id, version: offer.version }
    remember(pitch, user.id, input, result)
    pitch.negotiationHistory.push(traceAction(input.action === 'reject' ? 'Founder' : 'Host', offer.status, offer.id))
    await pitch.save()
    return result
  }

  const text = moderateInput(input.message)
  const { startup, panel } = await offerContext(pitch)
  termsForParent(input.terms, offer)
  planInvestment({ terms: input.terms, sharkId: String(offer.shark), panel, startup,
    minimumOwnership: env.FOUNDER_MIN_OWNERSHIP })
  if (!prior) {
    if (pitch.offerActions.some((entry) => entry.offerId === offer.id && entry.result?.status === 'pending')) {
      throw conflict('COUNTER_PENDING', 'A response is pending. Retry the same request ID.')
    }
    if (pitch.phase === 'OFFERS') {
      pitch.set(nextPitchState(pitch, 'OFFERS', 'NEGOTIATION'))
      if (offer.expiresAt && pitch.deadlineAt > offer.expiresAt) pitch.deadlineAt = offer.expiresAt
    }
    remember(pitch, user.id, input, { status: 'pending' })
    pitch.negotiationHistory.push({ ...traceAction('Founder', 'Counterproposal', text), details: { offerId: offer.id, version: offer.version, terms: input.terms } })
    await pitch.save()
  }

  const members = input.terms.partners.length
    ? input.terms.partners.map(({ sharkId }) => sharkId) : [String(offer.shark)]
  const responses = []
  for (const sharkId of members) {
    const requestId = input.requestId + '-' + sharkId
    responses.push(await engine.suggestNegotiation(pitch, { requestId, sharkId, terms: input.terms, message: text, offerId: offer.id }))
  }
  if (responses.every(({ action }) => action === 'ACCEPT')) return settle(pitchId, user.id, input, env, input.terms)
  pitch = await load(pitchId)
  const action = existingAction(pitch, user.id, input)
  if (action.result.status !== 'pending') return action.result
  offer = assertOffer(pitch, input)
  const current = await offerContext(pitch)
  const candidate = responses[0]?.offer
  const signature = (terms) => terms && JSON.stringify({ ...terms, partners: [...terms.partners].sort((a, b) => a.sharkId.localeCompare(b.sharkId)) })
  let nextTerms = responses.every((reply) => reply.action === 'COUNTER' && signature(reply.offer) === signature(candidate)) ? candidate : null
  let plan
  if (nextTerms) {
    try {
      termsForParent(nextTerms, offer)
      plan = planInvestment({ terms: nextTerms, sharkId: String(offer.shark), panel: current.panel,
        startup: current.startup, minimumOwnership: env.FOUNDER_MIN_OWNERSHIP })
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      nextTerms = null
    }
  }
  if (nextTerms) {
    offer.set({ terms: nextTerms, calculations: plan.calculations, amount: nextTerms.amount, equity: nextTerms.equity })
  } else if (responses.some(({ action }) => action === 'WITHDRAW' || action === 'OUT')) {
    offer.status = 'withdrawn'
  }
  offer.version += 1
  const status = nextTerms ? 'countered' : offer.status === 'withdrawn' ? 'withdrawn' : 'rejected'
  const result = { status, offerId: offer.id, version: offer.version }
  action.result = result
  pitch.markModified('offerActions')
  pitch.negotiationHistory.push({ ...traceAction('Investor panel', status, offer.id), details: { offerId: offer.id, version: offer.version, terms: nextTerms ?? undefined } })
  await pitch.save()
  return result
}

export function normalizeNegotiationError(error) {
  if (error instanceof mongoose.Error.VersionError) return conflict('OFFER_CHANGED', 'The pitch changed. Refresh and retry with current terms.')
  return error
}
