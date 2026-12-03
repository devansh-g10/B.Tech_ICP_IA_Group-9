import { setTimeout as delay } from 'node:timers/promises'
import { sanitizeOutput } from '../guardrails/content.js'
import { jsonSchemaFor, operationSchemas } from '../schemas/investor.js'

const WINDOW_TURNS = 6

function buildSummary(turns = []) {
  if (turns.length <= WINDOW_TURNS) return null
  const older = turns.slice(0, -WINDOW_TURNS)
  return older.map((t) => `Q(${t.shark}): ${t.text} -> A: ${t.skipped ? '[skipped]' : t.answer}`).join(' | ').slice(0, 1500)
}

function buildInstruction(operation, investor, state) {
  const p = investor?.persona
  const identity = investor
    ? `You are ${investor.name}, an AI investor specializing in ${p?.specialty ?? 'startup investing'}.`
    : 'You are the Shark Tank Arena investor panel moderator.'
  const personaRules = p
    ? `Tone: ${p.tone ?? 'Sharp and constructive'}. Thesis: ${p.thesis ?? ''}. Rules: ${p.systemPrompt ?? ''} Remaining budget: ${investor.remainingBudget ?? 0}.`
    : ''
  const difficultyGuide = {
    friendly: 'Difficulty: FRIENDLY. Be encouraging, give constructive hints, and offer founder-friendly terms when fundamentals make sense.',
    standard: 'Difficulty: STANDARD. Balance curiosity with sharp unit-economics scrutiny.',
    brutal: 'Difficulty: BRUTAL. Grill aggressively on unit economics, retention, and moat; challenge inflated multiples above 6x annualized revenue.',
  }[state?.difficulty] ?? ''
  const phaseRules = operation === 'question'
    ? 'Ask ONE sharp, respectful, non-repetitive business question about the startup or last answer. Never make an offer during QNA.'
    : operation === 'investment'
      ? 'Return action OFFER (with valid terms fitting your remainingBudget) or OUT (with offer: null). Never exceed remainingBudget.'
      : operation === 'negotiation'
        ? 'Respond to the founder counteroffer with ACCEPT, COUNTER (with valid offer <= remainingBudget), WITHDRAW, or OUT.'
        : 'Respond concisely and accurately based only on startup facts and transcript.'
  const evalNote = investor && state.evaluations?.[investor.sharkId]
    ? `Your previous private evaluation: ${JSON.stringify(state.evaluations[investor.sharkId])}`
    : ''
  return `${identity} ${personaRules} ${difficultyGuide} ${phaseRules} ${evalNote} Current task: ${operation}. Respond ONLY with valid JSON.`
}

function sanitizeResult(parsed) {
  if (!parsed || typeof parsed !== 'object') return parsed
  if (typeof parsed.text === 'string') parsed.text = sanitizeOutput(parsed.text)
  if (typeof parsed.reason === 'string') parsed.reason = sanitizeOutput(parsed.reason)
  if (typeof parsed.summary === 'string') parsed.summary = sanitizeOutput(parsed.summary)
  return parsed
}

export function createInvestorAgent({ generate, meter, trace }) {
  return async (operation, state, investor, extra = {}, validate) => {
    const sharkName = investor?.name ?? 'Panel'
    const systemInstruction = buildInstruction(operation, investor, state)
    const turns = state.turns ?? []
    const payload = {
      startup: state.startup,
      founderPitch: state.founderPitch,
      transcriptSummary: buildSummary(turns),
      recentTurns: turns.slice(-WINDOW_TURNS),
      ...extra,
    }
    const schema = operationSchemas[operation]
    const responseJsonSchema = jsonSchemaFor(operation)

    return trace('agent.' + operation, { pitchId: state.pitchId, shark: sharkName }, async () => {
      let repairHint = null
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const commit = await meter?.reserve?.({ pitchId: state.pitchId, eventId: state.eventId }, 2500)
          const contents = repairHint
            ? JSON.stringify({ ...payload, repairError: repairHint })
            : JSON.stringify(payload)
          const response = await generate({
            contents,
            config: {
              systemInstruction,
              temperature: operation === 'evaluation' ? 0.2 : 0.4,
              responseMimeType: 'application/json',
              ...(responseJsonSchema ? { responseJsonSchema } : {}),
              abortSignal: AbortSignal.timeout(20000),
            },
          })
          await commit?.(response.usageMetadata)
          const raw = sanitizeResult(JSON.parse(response.text))
          if (schema) {
            const check = schema.safeParse(raw)
            if (!check.success) {
              repairHint = 'Fix JSON schema validation error: ' + check.error.issues[0]?.message
              continue
            }
          }
          if (validate && !validate(raw)) {
            repairHint = 'Output violated domain rules (budget, phase, or uniqueness). Adjust and retry.'
            continue
          }
          return raw
        } catch (error) {
          if (attempt === 1) {
            await delay(300)
            repairHint = 'Previous output failed (' + (error?.message ?? 'invalid JSON') + '). Return strictly valid JSON.'
            continue
          }
          return null
        }
      }
      return null
    })
  }
}
