import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import { Event, Pitch, Poll, Shark, StageMessage, Startup } from '../models/index.js'
import { findPitch } from './arena.js'
import { transitionPitch } from '../controllers/pitches.js'
import { nextPitchState } from './pitchState.js'
import { ApiError } from '../utils/http.js'
import { findPersona } from '../ai/personas/panel.js'
import { normalizedTerms, planInvestment } from './finance.js'
import { respondToOffer, normalizeNegotiationError } from './negotiation.js'
import { createAiStore } from '../ai/graph/store.js'
import { moderateInput } from '../ai/guardrails/content.js'

const id = z.string().regex(/^[a-f0-9]{24}$/i)
const phase = z.enum(['LOBBY', 'PITCH', 'QNA', 'OFFERS', 'NEGOTIATION', 'NO_DEAL', 'CLOSED'])
const questionId = z.string().regex(/^\d{1,2}$/)
export const emojis = ['👏', '🔥', '❤️', '🤔', '💡']
const title = z.string().trim().min(1).max(120)
const actions = {
  'founder:pitch': z.strictObject({ text: z.string().trim().min(1).max(6000) }),
  'founder:answer': z.strictObject({ questionId, text: z.string().trim().min(1).max(6000) }),
  'host:start': z.strictObject({}),
  'host:phase': z.strictObject({ expectedPhase: phase.or(z.literal('DEAL')), phase }),
  'host:timer': z.strictObject({ minutes: z.number().int().min(1).max(30) }),
  'host:pause': z.strictObject({}),
  'host:resume': z.strictObject({}),
  'host:skip-shark': z.strictObject({ questionId }),
  'host:finish-qna': z.strictObject({ questionId }),
  'host:launch-poll': z.strictObject({
    question: z.string().trim().min(1).max(240), options: z.array(title).min(2).max(8),
  }),
  'host:close-poll': z.strictObject({ pollId: id }),
  'host:moderate': z.strictObject({ muted: z.boolean() }),
  'audience:vote': z.strictObject({ pollId: id, choice: z.number().int().min(0).max(7) }),
  'audience:react': z.strictObject({ emoji: z.enum(emojis) }),
}
const forbidden = () => new ApiError(403, 'STAGE_FORBIDDEN', 'Your role cannot perform this stage action.')
const conflict = (message) => new ApiError(409, 'STAGE_CONFLICT', message)

export function pollView(poll, voter) {
  const counts = poll.options.map(() => 0)
  for (const vote of poll.votes ?? []) counts[vote.choice] += 1
  return {
    id: poll.id, question: poll.question, options: poll.options, status: poll.status, counts,
    ...(voter ? { myVote: poll.votes?.find((vote) => vote.voter === voter)?.choice ?? null } : {}),
  }
}

export const hashVoter = (id) => createHash('sha256').update(id).digest('hex')

async function syncTranscript(pitch, ai) {
  const rows = []
  function add(key, speaker, text, sequence) {
    if (text) rows.push({ _id: pitch.id + ':' + key, pitch: pitch.id, speaker, text, sequence })
  }
  add('pitch', 'Founder', ai.founderPitch, 0)
  for (const turn of ai.turns ?? []) {
    add('q' + turn.id, turn.shark, turn.text, Number(turn.id) * 2)
    add('a' + turn.id, 'Founder', turn.answer, Number(turn.id) * 2 + 1)
  }
  if (ai.question) add('q' + ai.question.id, ai.question.shark, ai.question.text, Number(ai.question.id) * 2)
  if (!rows.length && pitch.transcript.length) {
    pitch.transcript.forEach(({ speaker, text }, index) => add('legacy-' + index, speaker, text, index))
  }
  if (rows.length) {
    await StageMessage.bulkWrite(rows.map(({ _id, ...row }) => ({
      updateOne: { filter: { _id }, update: { $setOnInsert: row }, upsert: true, timestamps: false },
    })), { ordered: false })
  }
  return StageMessage.find({ pitch: pitch.id }).sort({ sequence: 1 }).select('speaker text sequence').lean()
}

async function updatePitch(pitch, values) {
  const updated = await Pitch.findOneAndUpdate(
    { _id: pitch.id, __v: pitch.__v, updatedAt: pitch.updatedAt, phase: pitch.phase },
    { $set: values, $inc: { __v: 1 } }, { returnDocument: 'after', runValidators: true },
  )
  if (!updated) throw conflict('The stage changed. Refresh and try again.')
  return updated
}

export async function pauseStage(pitch, paused, reason = 'host') {
  if (!['PITCH', 'QNA', 'OFFERS', 'NEGOTIATION'].includes(pitch.phase)) throw conflict('The stage cannot be paused in this phase.')
  if (paused) {
    if (pitch.pausedAt) return pitch
    if (pitch.deadlineAt && pitch.deadlineAt <= new Date()) throw conflict('The stage timer has already expired.')
    return updatePitch(pitch, { pausedAt: new Date(), pauseReason: reason })
  }
  if (!pitch.pausedAt || (reason === 'disconnect' && pitch.pauseReason !== 'disconnect')) return pitch
  const elapsed = Date.now() - pitch.pausedAt.getTime()
  const deadlineAt = pitch.deadlineAt ? new Date(pitch.deadlineAt.getTime() + elapsed) : null
  const offers = pitch.offers.map((source) => {
    const offer = source.toObject()
    if (offer.status === 'offered' && offer.expiresAt) offer.expiresAt = new Date(offer.expiresAt.getTime() + elapsed)
    return offer
  })
  return updatePitch(pitch, { pausedAt: null, pauseReason: null, deadlineAt, offers })
}

export function createStage(env, selectEngine) {
  const audienceRate = new Map()
  async function access(pitchId, identity) {
    if (!id.safeParse(pitchId).success) throw new ApiError(400, 'INVALID_ID', 'Invalid pitch ID.')
    if (identity.role === 'audience') {
      const pitch = await Pitch.findOne({ _id: pitchId, event: identity.eventId, mode: 'live' })
      if (!pitch || !await Event.exists({ _id: identity.eventId, status: 'live' })) throw forbidden()
      return pitch
    }
    if (!['founder', 'host'].includes(identity.role)) throw forbidden()
    return findPitch(identity, pitchId)
  }

  async function snapshot(pitch) {
    const ai = await selectEngine(pitch).session(pitch)
    const transcript = await syncTranscript(pitch, ai)
    const investors = await Shark.find({ _id: { $in: pitch.panel.map((entry) => entry.shark) } }).select('slug specialty').lean()
    const lookup = new Map(investors.map((entry) => [String(entry._id), entry]))
    const event = pitch.event ? await Event.findById(pitch.event).select('panel status budgetCurrency').lean() : null
    const startup = await Startup.findById(pitch.startup).select('currency monthlyRevenue').lean()
    const currency = pitch.offerCurrency || startup?.currency || event?.budgetCurrency || null
    const offers = pitch.offers.flatMap((offer) => {
      if (offer.status === 'offered') {
        if (event?.budgetCurrency && event.budgetCurrency !== currency) return []
        try {
          const { calculations } = planInvestment({ terms: normalizedTerms(offer), sharkId: String(offer.shark),
            panel: (event ?? pitch).panel, startup: startup ?? {}, minimumOwnership: env.FOUNDER_MIN_OWNERSHIP })
          return [{ ...offer.toObject(), calculations }]
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
          return []
        }
      }
      return [offer.toObject()]
    })
    const polls = pitch.event ? await Poll.find({ pitch: pitch.id }).select('+votes').sort('-createdAt').limit(12) : []
    return {
      id: pitch.id, eventId: pitch.event?.toString() ?? null, title: pitch.startupName, phase: pitch.phase,
      mode: pitch.mode, difficulty: pitch.difficulty ?? 'standard', demo: Boolean(pitch.demo), currency,
      deadlineAt: pitch.deadlineAt, serverTime: new Date(), pausedAt: pitch.pausedAt ?? null,
      reactionsMuted: pitch.reactionsMuted, outcome: pitch.finalOutcome, transcript, offers,
      question: ai.question, speaking: ai.question?.shark ?? null,
      history: pitch.negotiationHistory, polls: polls.map((poll) => pollView(poll)),
      panel: pitch.panel.map(({ shark, name }) => {
        const record = lookup.get(String(shark))
        const persona = findPersona(record?.slug)
        return { id: String(shark), name, specialty: record?.specialty, personality: persona?.personality,
          portrait: ['vikram', 'kabir', 'naina', 'arjun', 'meher'].indexOf(persona?.slug) }
      }),
    }
  }

  async function act(pitchId, identity, name, raw = {}) {
    const pitch = await access(pitchId, identity)
    const engine = selectEngine(pitch)
    const practiceOwner = pitch.mode === 'practice' && identity.role === 'founder'
    if (name.startsWith('host:') && identity.role !== 'host' && !practiceOwner) throw forbidden()
    if (name.startsWith('founder:') && identity.role !== 'founder' && !(name === 'founder:offer-response' && identity.role === 'host')) throw forbidden()
    if (name.startsWith('audience:') && identity.role !== 'audience') throw forbidden()
    if (pitch.mode === 'live' && !await Event.exists({ _id: pitch.event, status: 'live' })) throw conflict('The event must be live.')
    if (name === 'founder:offer-response') {
      try {
        return await respondToOffer(pitch.id, identity, raw, { env, engine })
      } catch (error) {
        throw normalizeNegotiationError(error)
      }
    }
    const parsed = actions[name]?.safeParse(raw)
    if (!parsed?.success) throw new ApiError(400, 'INVALID_STAGE_ACTION', 'Check the action arguments.')
    const data = parsed.data
    if (identity.role === 'audience') {
      const now = Date.now()
      const key = identity.id + ':' + name
      if ((audienceRate.get(key) ?? 0) > now) throw new ApiError(429, 'STAGE_RATE_LIMIT', 'Please wait before trying again.')
      audienceRate.set(key, now + (name === 'audience:react' ? 1000 : 400))
      if (audienceRate.size > 1000) {
        for (const [id, time] of audienceRate) if (time <= now) audienceRate.delete(id)
      }
    }
    switch (name) {
      case 'founder:pitch':
        if (pitch.pausedAt) throw conflict('The stage is paused.')
        return engine.start(pitch, data.text)
      case 'founder:answer':
      case 'host:skip-shark':
      case 'host:finish-qna':
        if (pitch.pausedAt) throw conflict('The stage is paused.')
        return engine.submit(pitch, { ...data, action: name.split(':')[0] === 'founder' ? 'answer' : name === 'host:skip-shark' ? 'skip' : 'finish' })
      case 'host:start':
        return transitionPitch(identity, pitch.id, { expectedPhase: 'LOBBY', phase: 'PITCH' }, engine)
      case 'host:phase':
        return transitionPitch(identity, pitch.id, data, engine)
      case 'host:timer':
        if (!['PITCH', 'QNA'].includes(pitch.phase) || pitch.pausedAt) throw conflict('The timer can be set during an active pitch or Q&A.')
        return updatePitch(pitch, { deadlineAt: new Date(Date.now() + data.minutes * 60000) })
      case 'host:pause':
        return pauseStage(pitch, true)
      case 'host:resume':
        return pauseStage(pitch, false)
      case 'host:moderate':
        return updatePitch(pitch, { reactionsMuted: data.muted })
      case 'host:launch-poll': {
        if (!pitch.event || ['LOBBY', 'CLOSED'].includes(pitch.phase)) throw conflict('Start a live pitch before launching a poll.')
        const options = data.options.map((label) => moderateInput(label))
        if (new Set(options.map((option) => option.toLowerCase())).size !== options.length) {
          throw new ApiError(422, 'DUPLICATE_POLL_OPTIONS', 'Enter different options for the poll.')
        }
        return pollView(await Poll.create({
          pitch: pitch.id, event: pitch.event, question: moderateInput(data.question), options, status: 'open',
        }))
      }
      case 'host:close-poll': {
        const poll = await Poll.findOneAndUpdate({ _id: data.pollId, pitch: pitch.id, status: 'open' },
          { $set: { status: 'closed' } }, { returnDocument: 'after' }).select('+votes')
        if (!poll) throw conflict('This poll is already closed or unavailable.')
        return pollView(poll)
      }
      case 'audience:vote': {
        if (pitch.phase === 'CLOSED') throw conflict('The pitch has ended.')
        const voter = hashVoter(identity.id)
        const poll = await Poll.findOneAndUpdate({
          _id: data.pollId, pitch: pitch.id, status: 'open', 'votes.voter': { $ne: voter },
          ['options.' + data.choice]: { $exists: true },
        }, { $push: { votes: { voter, choice: data.choice } } }, { returnDocument: 'after' }).select('+votes')
        if (!poll) throw conflict('You already voted, or this poll or option is unavailable.')
        return pollView(poll, voter)
      }
      case 'audience:react':
        if (pitch.reactionsMuted || ['LOBBY', 'CLOSED'].includes(pitch.phase)) throw conflict('Reactions are disabled on this stage.')
        return data
      default:
        throw new ApiError(400, 'INVALID_STAGE_ACTION', 'This stage action is unavailable.')
    }
  }

  async function expire(pitch) {
    if (!['OFFERS', 'NEGOTIATION'].includes(pitch.phase) || pitch.pausedAt ||
        !pitch.deadlineAt || pitch.deadlineAt > new Date()) return false
    const offers = pitch.offers.map((offer) => offer.status === 'offered'
      ? { ...offer.toObject(), status: 'withdrawn', version: offer.version + 1 } : offer.toObject())
    const update = nextPitchState(pitch, pitch.phase, 'NO_DEAL')
    try {
      await updatePitch(pitch, { ...update, offers, negotiationHistory: [
        ...pitch.negotiationHistory, { speaker: 'Arena', text: 'Negotiation deadline reached.', at: new Date() },
      ] })
      return true
    } catch (error) {
      if (!(error instanceof ApiError) && !(error instanceof mongoose.Error.VersionError)) throw error
      return false
    }
  }

  return {
    access, snapshot, act, expire,
    eventUsage: (eventId) => createAiStore(env).usage(eventId, 'event'),
    async votesFor(pitchId, voter) {
      const polls = await Poll.find({ pitch: pitchId, 'votes.voter': voter }).select('+votes').sort('-createdAt').limit(12)
      return polls.map((poll) => pollView(poll, voter))
    },
  }
}
