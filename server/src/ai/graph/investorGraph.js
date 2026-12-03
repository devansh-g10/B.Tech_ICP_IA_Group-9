import { Annotation, END, START, StateGraph, interrupt } from '@langchain/langgraph'
import { moderateInput } from '../guardrails/content.js'
import { validTerms, validateProposals } from '../agents/offers.js'
import { qnaFinished, questionIsNew, questionIsRelevant, selectInvestor } from './turns.js'

const fields = [
  'pitchId', 'eventId', 'mode', 'difficulty', 'founderPitch', 'questionLimit', 'startup', 'panel', 'deadlineAt',
  'turns', 'evaluations', 'pending', 'selected', 'submission', 'reaction', 'finish',
  'decisions', 'proposals', 'feedback', 'negotiationRequest', 'negotiationResult',
]
const stateSchema = Annotation.Root(Object.fromEntries(fields.map((name) => [name, Annotation()])))

export function compileInvestorGraph({ checkpointer, load, agent, store, trace }) {
  const node = (name, handler) => async (state) => trace('graph.' + name, {
    pitchId: state.pitchId, operation: name,
  }, () => handler(state))

  return new StateGraph(stateSchema)
    .addNode('load_confirmed_startup', node('load_confirmed_startup', async (state) => ({
      ...await load(state.pitchId), turns: [], evaluations: {}, finish: false,
    })))
    .addNode('moderate_pitch', node('moderate_pitch', (state) => ({ founderPitch: moderateInput(state.founderPitch) })))
    .addNode('select_next_shark', node('select_next_shark', (state) => ({ selected: selectInvestor(state) })))
    .addNode('generate_question', node('generate_question', async (state) => {
      const investor = state.selected
      const reserved = state.panel.filter(({ sharkId }) => sharkId !== investor.sharkId)
        .flatMap(({ persona }) => persona.questions.map((text) => ({ text })))
      const acceptable = (text) => questionIsNew(text, state.turns) && questionIsNew(text, reserved) && questionIsRelevant(text, state)
      const reply = await agent('question', state, investor, undefined, ({ text }) => acceptable(text))
      const text = reply?.text ?? investor.persona.questions.find((value) => questionIsNew(value, state.turns))
      if (!text) return { pending: null, finish: true }
      return { pending: {
        id: String(state.turns.length + 1), sharkId: investor.sharkId, shark: investor.name, text,
        topic: investor.persona.specialty, at: new Date().toISOString(),
      } }
    }))
    .addNode('wait_for_founder', node('wait_for_founder', (state) => ({
      submission: interrupt({
        questionId: state.pending.id, text: state.pending.text, shark: state.pending.shark,
      }),
    })))
    .addNode('moderate_answer', node('moderate_answer', (state) => ({
      submission: state.submission.action === 'answer'
        ? { ...state.submission, text: moderateInput(state.submission.text) } : state.submission,
    })))
    .addNode('process_answer', node('process_answer', (state) => ({
      turns: state.submission.action === 'finish' ? state.turns : [...state.turns, {
        ...state.pending, answerAt: new Date().toISOString(), answer: state.submission.text ?? null, skipped: state.submission.action === 'skip',
      }],
      finish: state.submission.action === 'finish',
      deadlineAt: state.submission.deadlineAt ?? state.deadlineAt,
      reaction: null,
    })))
    .addNode('update_private_evaluations', node('update_private_evaluations', async (state) => {
      const turn = state.turns.length
      const values = await Promise.all(state.panel.map(async (investor) => {
        const { sharkId } = investor
        const saved = await store.evaluation(state.pitchId, sharkId, turn)
        if (saved) return [sharkId, saved.value ?? state.evaluations[sharkId] ?? null]
        const value = await agent('evaluation', state, investor)
        await store.saveEvaluation(state.pitchId, sharkId, turn, value)
        return [sharkId, value ?? state.evaluations[sharkId] ?? null]
      }))
      const reply = await agent('reaction', state, state.selected)
      return {
        evaluations: Object.fromEntries(values),
        reaction: reply ? { shark: state.selected.name, text: reply.text } : null,
      }
    }))
    .addNode('check_qna_completion', node('check_qna_completion', (state) => ({
      pending: null, finish: qnaFinished(state),
    })))
    .addNode('generate_investment_decisions', node('generate_investment_decisions', async (state) => {
      const votes = await Promise.all(state.panel.map(async (investor) => {
        const decision = await agent('investment', state, investor, undefined, (reply) =>
          reply.action === 'OUT' ? reply.offer === null : Boolean(reply.offer && validTerms(reply.offer)))
        return [investor.sharkId, decision ?? { action: 'OUT', reason: 'No validated investment decision was available.', offer: null }]
      }))
      return { decisions: Object.fromEntries(votes), pending: null }
    }))
    .addNode('validate_proposed_offers', node('validate_proposed_offers', (state) => ({
      proposals: validateProposals(state.decisions, state.panel),
    })))
    .addNode('process_negotiation_decision', node('process_negotiation_decision', async (state) => {
      const investor = state.panel.find(({ sharkId }) => sharkId === state.negotiationRequest.sharkId)
      if (!investor) return { negotiationResult: null }
      const reply = await agent('negotiation', state, investor, { request: state.negotiationRequest }, (result) =>
        result.action === 'COUNTER'
          ? Boolean(result.offer && validTerms(result.offer) &&
            (result.offer.partners.length ? result.offer.partners.find((entry) => entry.sharkId === investor.sharkId)?.contribution : result.offer.amount) <= investor.remainingBudget)
          : result.offer === null)
      return { negotiationResult: reply ?? { action: 'OUT', reason: 'No validated negotiation response was available.', offer: null } }
    }))
    .addNode('prepare_final_feedback', node('prepare_final_feedback', async (state) => ({
      feedback: await agent('feedback', state, null, { validatedOfferCount: state.proposals.length }) ?? {
        summary: 'AI feedback was unavailable. Review the question transcript before your next pitch.',
        strengths: [], improvements: [],
      },
    })))
    .addConditionalEdges(START, (state) => state.mode === 'negotiation' ? 'process_negotiation_decision' : 'load_confirmed_startup',
      ['process_negotiation_decision', 'load_confirmed_startup'])
    .addEdge('load_confirmed_startup', 'moderate_pitch')
    .addEdge('moderate_pitch', 'check_qna_completion')
    .addConditionalEdges('check_qna_completion', (state) => state.finish ? 'generate_investment_decisions' : 'select_next_shark',
      ['generate_investment_decisions', 'select_next_shark'])
    .addEdge('select_next_shark', 'generate_question')
    .addConditionalEdges('generate_question', (state) => state.pending ? 'wait_for_founder' : 'generate_investment_decisions',
      ['wait_for_founder', 'generate_investment_decisions'])
    .addEdge('wait_for_founder', 'moderate_answer')
    .addEdge('moderate_answer', 'process_answer')
    .addConditionalEdges('process_answer', (state) => state.submission.action === 'answer' ? 'update_private_evaluations' : 'check_qna_completion',
      ['update_private_evaluations', 'check_qna_completion'])
    .addEdge('update_private_evaluations', 'check_qna_completion')
    .addEdge('generate_investment_decisions', 'validate_proposed_offers')
    .addEdge('validate_proposed_offers', 'prepare_final_feedback')
    .addEdge('prepare_final_feedback', END)
    .addEdge('process_negotiation_decision', END)
    .compile({ checkpointer })
}

