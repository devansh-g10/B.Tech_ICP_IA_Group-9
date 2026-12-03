import { z } from 'zod'
import { createGemini } from '../ai/gemini.js'
import { Startup } from '../models/index.js'
import { findPitch } from './arena.js'
import { calculateTerms, normalizedTerms } from './finance.js'
import { ApiError } from '../utils/http.js'

const coachSchema = z.strictObject({
  suggestedAmount: z.number().finite().positive(),
  suggestedEquity: z.number().finite().positive().max(49),
  rationale: z.string().trim().min(10).max(500),
  suggestedMessage: z.string().trim().min(10).max(500),
  talkingPoints: z.array(z.string().trim().min(3).max(200)).min(1).max(4),
})

export function computeHeuristicCounter(offer, startup = {}) {
  const terms = normalizedTerms(offer)
  const askEquity = startup.equityOffered ?? terms.equity
  const targetEquity = Number(Math.max(1, Math.min(49, ((terms.equity + askEquity) / 2) * 0.9)).toFixed(2))
  const currentCalc = calculateTerms(terms, startup.monthlyRevenue ?? null)
  const targetCalc = calculateTerms({ ...terms, equity: targetEquity }, startup.monthlyRevenue ?? null)

  const talkingPoints = [
    `Anchor valuation near ${targetCalc.postMoney ? targetCalc.postMoney.toLocaleString() : 'target'} by stepping equity from ${terms.equity}% to ${targetEquity}%.`,
    startup.monthlyRevenue
      ? `Highlight annualized revenue run-rate (${(startup.monthlyRevenue * 12).toLocaleString()}) to defend a tighter dilution cap.`
      : 'Emphasize growth velocity and capital efficiency to justify lower dilution.',
    terms.royaltyRate > 0
      ? 'Request a lower royalty cap or faster sunset once principal is recovered.'
      : 'Offer milestone-linked execution clarity in exchange for keeping founder stake above 51%.',
  ]

  return {
    suggestedAmount: terms.amount,
    suggestedEquity: targetEquity,
    currentPostMoney: currentCalc.postMoney,
    targetPostMoney: targetCalc.postMoney,
    rationale: `Splitting the gap between the offer (${terms.equity}%) and your target keeps ${100 - targetEquity}% founder ownership while preserving deal momentum.`,
    suggestedMessage: `We value your partnership and would like to propose ${terms.amount.toLocaleString()} for ${targetEquity}% equity, backed by our traction and unit economics.`,
    talkingPoints,
  }
}

export async function adviseCounter(user, pitchId, offerId, env = {}, generate) {
  if (user.role !== 'founder') throw new ApiError(403, 'FORBIDDEN', 'Only founders can request counter-offer coaching.')
  const pitch = await findPitch(user, pitchId)
  if (!['OFFERS', 'NEGOTIATION'].includes(pitch.phase)) {
    throw new ApiError(409, 'COACH_UNAVAILABLE', 'Counter-offer coaching is available during offers and negotiation.')
  }
  const offer = pitch.offers.id(offerId)
  if (!offer || offer.status !== 'offered') throw new ApiError(404, 'OFFER_NOT_FOUND', 'Active offer not found.')
  const startup = await Startup.findById(pitch.startup)
    .select('name sector monthlyRevenue grossMargin customers fundingAsk equityOffered currency').lean()

  const fallback = computeHeuristicCounter(offer, startup ?? {})
  const llm = generate ?? (env.GEMINI_API_KEY ? createGemini(env) : null)
  if (!llm) return { mode: 'heuristic', ...fallback }

  try {
    const response = await llm({
      contents: JSON.stringify({
        startup: startup ?? { name: pitch.startupName },
        offer: normalizedTerms(offer),
        baseline: fallback,
      }),
      config: {
        systemInstruction: 'You are a startup fundraising advisor. Suggest a realistic counter-offer (keeping equity <= 49) and concise talking points based ONLY on the supplied startup metrics and offer. Return strictly valid JSON matching the schema.',
        temperature: 0.3,
        responseMimeType: 'application/json',
        responseJsonSchema: z.toJSONSchema(coachSchema),
        abortSignal: AbortSignal.timeout(12000),
      },
    })
    const parsed = coachSchema.safeParse(JSON.parse(response.text))
    if (!parsed.success) return { mode: 'heuristic', ...fallback }
    const targetCalc = calculateTerms(
      { ...normalizedTerms(offer), amount: parsed.data.suggestedAmount, equity: parsed.data.suggestedEquity },
      startup?.monthlyRevenue ?? null,
    )
    return {
      mode: 'gemini',
      currentPostMoney: fallback.currentPostMoney,
      targetPostMoney: targetCalc.postMoney,
      ...parsed.data,
    }
  } catch {
    return { mode: 'heuristic', ...fallback }
  }
}
