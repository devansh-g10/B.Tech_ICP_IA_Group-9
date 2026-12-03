import { z } from 'zod'

const objectId = z.string().regex(/^[a-f0-9]{24}$/i)

export const partner = z.strictObject({
  sharkId: objectId,
  contribution: z.number().finite().positive().max(1e12),
})

export const offer = z.strictObject({
  instrument: z.enum(['EQUITY', 'DEBT', 'ROYALTY', 'MIXED']),
  amount: z.number().finite().positive().max(1e12),
  equity: z.number().finite().min(0).max(100),
  annualInterest: z.number().finite().min(0).max(100).default(0),
  termMonths: z.number().int().min(0).max(360).default(0),
  royaltyRate: z.number().finite().min(0).max(100).default(0),
  royaltyCap: z.number().finite().min(0).max(1e12).default(0),
  partners: z.array(partner).default([]),
})

export const questionReply = z.strictObject({
  action: z.literal('ASK_QUESTION'),
  text: z.string().trim().min(5).max(500),
})

export const reactionReply = z.strictObject({
  action: z.literal('REACTION'),
  text: z.string().trim().min(3).max(400),
})

const score = z.number().int().min(1).max(10)
export const evaluationReply = z.strictObject({
  team: score,
  market: score,
  traction: score,
  unitEconomics: score,
  valuation: score,
  strengths: z.array(z.string().trim().min(1).max(200)).max(5),
  concerns: z.array(z.string().trim().min(1).max(200)).max(5),
  reasoning: z.string().trim().min(3).max(600),
})

export const investmentDecision = z.strictObject({
  action: z.enum(['OFFER', 'OUT']),
  reason: z.string().trim().min(3).max(500),
  offer: offer.nullable(),
})

export const negotiationDecision = z.strictObject({
  action: z.enum(['ACCEPT', 'COUNTER', 'WITHDRAW', 'OUT']),
  reason: z.string().trim().min(3).max(500),
  offer: offer.nullable(),
})

export const feedbackReply = z.strictObject({
  summary: z.string().trim().min(10).max(1200),
  strengths: z.array(z.string().trim().min(1).max(240)).max(5),
  improvements: z.array(z.string().trim().min(1).max(240)).max(5),
})

export const operationSchemas = {
  question: questionReply,
  reaction: reactionReply,
  evaluation: evaluationReply,
  investment: investmentDecision,
  negotiation: negotiationDecision,
  feedback: feedbackReply,
}

export function jsonSchemaFor(operation) {
  const schema = operationSchemas[operation]
  return schema ? z.toJSONSchema(schema) : undefined
}
