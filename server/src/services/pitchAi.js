import { Command } from '@langchain/langgraph'
import { RunTree } from 'langsmith/run_trees'
import { withRunTree } from 'langsmith/traceable'
import { createInvestorAgent } from '../ai/agents/investor.js'
import { validTerms } from '../ai/agents/offers.js'
import { moderateInput } from '../ai/guardrails/content.js'
import { compileInvestorGraph } from '../ai/graph/investorGraph.js'
import { createAiStore } from '../ai/graph/store.js'
import { findPersona } from '../ai/personas/panel.js'
import { createTrace } from '../ai/trace.js'
import { Event, Pitch, Shark, Startup } from '../models/index.js'
import { ApiError } from '../utils/http.js'
import { applyAiResult } from './pitchState.js'

const startupFields = 'name summary industry sector stage monthlyRevenue grossMargin customers growthMetrics businessModel fundingAsk equityOffered currency'

async function loadPitch(pitchId) {
  const pitch = await Pitch.findOne({ _id: pitchId, phase: 'QNA' })
  if (!pitch) throw new ApiError(409, 'AI_WRONG_PHASE', 'Open the Q&A phase before starting the AI panel.')
  const startup = await Startup.findOne({
    _id: pitch.startup, deletedAt: null, confirmationStatus: 'confirmed',
  }).select(startupFields + ' -_id').lean()
  if (!startup) throw new ApiError(409, 'STARTUP_INELIGIBLE', 'Confirm the startup profile before starting AI Q&A.')
  const sharks = await Shark.find({ _id: { $in: pitch.panel.map(({ shark }) => shark) } }).select('slug').lean()
  const slugs = new Map(sharks.map(({ _id, slug }) => [String(_id), slug]))
  const panel = pitch.panel.map(({ shark, name, remainingBudget }) => ({
    sharkId: String(shark), name, remainingBudget, persona: findPersona(slugs.get(String(shark))),
  }))
  if (panel.length !== 5 || panel.some(({ persona }) => !persona) || new Set(panel.map(({ persona }) => persona.slug)).size !== 5) {
    throw new ApiError(409, 'AI_PANEL_UNAVAILABLE', 'Use a panel with the five configured AI investor personas.')
  }
  return { startup, panel, eventId: pitch.event?.toString() ?? null, deadlineAt: pitch.deadlineAt?.toISOString() ?? null }
}

function config(thread) {
  return { configurable: { thread_id: thread }, callbacks: [], recursionLimit: 30 }
}

// Suppress automatic LangChain argument recording even when an operator has enabled its tracer.
function privateGraphCall(operation) {
  return withRunTree(new RunTree({ name: 'Private arena graph', tracingEnabled: false }), operation)
}

function interruption(snapshot) {
  return snapshot.tasks?.some((task) => task.interrupts?.length)
}

function publicSession(state, control) {
  return {
    founderPitch: state?.founderPitch ?? null,
    started: Boolean(state?.pitchId), paused: Boolean(control?.paused),
    questionLimit: state?.questionLimit ?? null,
    question: state?.pending ? { id: state.pending.id, shark: state.pending.shark, text: state.pending.text } : null,
    turns: (state?.turns ?? []).map(({ id, shark, text, answer, skipped }) => ({ id, shark, text, answer, skipped })),
    reaction: state?.reaction ?? null,
    complete: Boolean(state?.feedback),
    feedback: state?.feedback ?? null,
  }
}

export function createPitchAi(env, generate, { store = createAiStore(env), trace = createTrace(env), providerReady = Boolean(env.GEMINI_API_KEY) } = {}) {
  const agent = createInvestorAgent({ generate, meter: store, trace })
  let setup
  async function getGraph() {
    if (!setup) {
      const checkpointer = store.checkpointer()
      setup = Promise.resolve(checkpointer.setup?.()).then(() => compileInvestorGraph({
        checkpointer, load: loadPitch, agent, store, trace,
      })).catch((error) => {
        setup = null
        throw error
      })
    }
    return setup
  }

  async function checkEvent(pitch) {
    if (pitch.mode === 'live' && !await Event.exists({ _id: pitch.event, status: 'live' })) {
      throw new ApiError(409, 'EVENT_NOT_LIVE', 'This event must be live to run the AI panel.')
    }
  }

  async function commitIfComplete(pitch, values) {
    if (!values?.feedback) return
    await applyAiResult(pitch.id, values, await store.usage(pitch.id), env)
  }

  function mutate(pitch, operation) {
    return store.withLease(pitch.id, async () => {
      const current = await Pitch.findById(pitch.id)
      if (!current || current.phase !== 'QNA') throw new ApiError(409, 'AI_WRONG_PHASE', 'AI Q&A is available in the Q&A phase.')
      if (current.pausedAt) throw new ApiError(409, 'AI_PAUSED', 'The host paused this pitch.')
      await checkEvent(current)
      const graph = await getGraph()
      const settings = config(pitch.id)
      return privateGraphCall(() => trace('graph', { pitchId: pitch.id, operation: 'qna' }, async () => {
        let snapshot = await graph.getState(settings)
        if (snapshot.values?.pitchId && snapshot.next?.length && !interruption(snapshot)) {
          await graph.invoke(null, settings)
          snapshot = await graph.getState(settings)
        }
        if (!snapshot.values?.feedback) await operation(graph, settings, snapshot, current)
        const final = await graph.getState(settings)
        await commitIfComplete(current, final.values)
        return publicSession(final.values, await store.getControl(pitch.id))
      }))
    })
  }

  return {
    // All public callers source pitch from the existing authorization service.
    async session(pitch) {
      if (!['QNA', 'OFFERS', 'NEGOTIATION', 'DEAL', 'NO_DEAL', 'CLOSED'].includes(pitch.phase)) {
        return publicSession(null, null)
      }
      const graph = await getGraph()
      const snapshot = await privateGraphCall(() => graph.getState(config(pitch.id)))
      const session = publicSession(snapshot.values, await store.getControl(pitch.id))
      return { ...session, paused: Boolean(pitch.pausedAt || session.paused) }
    },
    start(pitch, founderPitch) {
      const text = moderateInput(founderPitch)
      if (!providerReady) throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Configure Gemini to start AI Q&A.')
      return mutate(pitch, async (graph, settings, snapshot) => {
        if (!snapshot.values?.pitchId) {
          await graph.invoke({
            pitchId: pitch.id, mode: 'qna', difficulty: pitch.difficulty ?? 'standard', founderPitch: text,
            questionLimit: env.AI_QUESTION_LIMIT ?? 10,
          }, settings)
        }
      })
    },
    submit(pitch, command) {
      const input = command.action === 'answer' ? { ...command, text: moderateInput(command.text) } : command
      return mutate(pitch, async (graph, settings, snapshot, current) => {
        const control = await store.getControl(pitch.id)
        const state = snapshot.values
        if (!interruption(snapshot) || state.pending?.id !== input.questionId) {
          throw new ApiError(409, 'STALE_QUESTION', 'Refresh the Q&A session before answering.')
        }
        if (control?.paused && input.action !== 'finish') throw new ApiError(409, 'AI_PAUSED', 'The host paused this pitch.')
        const expired = current.deadlineAt && Date.now() >= current.deadlineAt
        await graph.invoke(new Command({ resume: expired ? { action: 'finish' } : { ...input, deadlineAt: current.deadlineAt?.toISOString() ?? null } }), settings)
      })
    },
    pause(pitch, paused) {
      return mutate(pitch, async (graph, settings, snapshot) => {
        if (!interruption(snapshot)) throw new ApiError(409, 'AI_NOT_WAITING', 'Start the AI panel before using pitch controls.')
        await store.setPaused(pitch.id, paused)
      })
    },
    recover(pitch) {
      return mutate(pitch, async () => {})
    },
    async suggestNegotiation(pitch, { requestId, sharkId, terms, message, offerId }) {
      if (pitch.phase !== 'NEGOTIATION' || !validTerms(terms) ||
          typeof requestId !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(requestId)) {
        throw new ApiError(409, 'INVALID_NEGOTIATION', 'A valid individual counterproposal requires the negotiation phase.')
      }
      await checkEvent(pitch)
      return store.withLease(pitch.id, () => privateGraphCall(async () => {
        const current = await Pitch.findOne({ _id: pitch.id, phase: 'NEGOTIATION' })
        const openOffer = current?.offers.find((offer) =>
          (!offerId || offer.id === offerId) && offer.status === 'offered' &&
          (String(offer.shark) === sharkId || offer.terms?.partners?.some((partner) => partner.sharkId === sharkId)))
        if (!openOffer) {
          throw new ApiError(409, 'NO_VALID_OFFERS', 'That investor has no open offer for this pitch.')
        }
        const graph = await getGraph()
        const { values } = await graph.getState(config(pitch.id))
        const investor = values.panel?.find((entry) => entry.sharkId === sharkId)
        if (!values.feedback || !investor) throw new ApiError(409, 'AI_PANEL_UNAVAILABLE', 'No completed AI panel is available.')
        const event = current.event ? await Event.findById(current.event).select('panel') : null
        const budget = (event ?? current).panel.find((entry) => String(entry.shark) === sharkId)?.remainingBudget
        const contribution = terms.partners.length ? terms.partners.find((partner) => partner.sharkId === sharkId)?.contribution : terms.amount
        if (budget == null || contribution == null || contribution > budget) throw new ApiError(409, 'INVALID_NEGOTIATION', 'The counterproposal exceeds the investor budget.')
        const settings = config(pitch.id + ':negotiation:' + requestId)
        const existing = await graph.getState(settings)
        const negotiationRequest = {
          sharkId, terms, message: moderateInput(message),
          currentOffer: openOffer.terms ?? { amount: openOffer.amount, equity: openOffer.equity },
        }
        if (existing.values.negotiationRequest &&
            JSON.stringify(existing.values.negotiationRequest) !== JSON.stringify(negotiationRequest)) {
          throw new ApiError(409, 'INVALID_NEGOTIATION', 'The request ID already belongs to a different counterproposal.')
        }
        if (existing.values.negotiationResult) return existing.values.negotiationResult
        const output = await graph.invoke({
          pitchId: pitch.id, mode: 'negotiation', eventId: values.eventId, startup: values.startup,
          founderPitch: values.founderPitch, turns: values.turns, evaluations: { [sharkId]: values.evaluations[sharkId] },
          panel: values.panel.map((entry) => entry.sharkId === sharkId ? { ...entry, remainingBudget: budget } : entry),
          negotiationRequest,
        }, settings)
        return output.negotiationResult
      }))
    },
    manualQnaTransition(pitch, transition) {
      return store.withLease(pitch.id, async () => {
        const graph = await getGraph()
        const { values } = await privateGraphCall(() => graph.getState(config(pitch.id)))
        if (values.pitchId) throw new ApiError(409, 'AI_SESSION_ACTIVE', 'Finish the AI Q&A from the investor panel controls.')
        return transition()
      })
    },
  }
}

