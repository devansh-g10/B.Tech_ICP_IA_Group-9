import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { deckAnalysisPrompt } from '../ai/prompts/deckAnalysis.js'
import { businessExtraction } from '../validators/arena.js'
import { ApiError } from '../utils/http.js'

const financialFields = ['monthlyRevenue', 'grossMargin', 'customers', 'fundingAsk', 'equityOffered', 'currency']
const quote = z.string().trim().min(1).max(300).nullable()
const withEvidence = businessExtraction.extend({
  evidence: z.strictObject(Object.fromEntries(financialFields.map((field) => [field, quote]))),
})

function geminiSchema(schema) {
  if (schema.type === 'object') return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(schema.properties).map(([field, property]) => [
      field, geminiSchema(property),
    ])),
    required: schema.required,
  }
  return { type: schema.anyOf.map(({ type }) => type) }
}

const responseJsonSchema = geminiSchema(z.toJSONSchema(withEvidence))
const attemptMs = 10000
const multipliers = {
  k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, m: 1e6, million: 1e6,
  crore: 1e7, crores: 1e7, b: 1e9, bn: 1e9, billion: 1e9,
}

function hasNumber(excerpt, value) {
  const matches = excerpt.replaceAll('−', '-').matchAll(
    /([+-]?\d+(?:,\d{2,3})*(?:\.\d+)?)(?:\s*(thousand|lakhs?|million|crores?|billion|bn|[kmb])\b)?/gi,
  )
  return Array.from(matches).some(([, number, unit]) => {
    const observed = Number(number.replaceAll(',', '')) * (multipliers[unit?.toLowerCase()] ?? 1)
    return Math.abs(observed - value) < 0.000001
  })
}

function retainGroundedValues(text, result) {
  const { evidence, ...data } = result
  const normalize = (value) => value.replace(/\s+/g, ' ').trim()
  const document = normalize(text)
  for (const field of financialFields) {
    if (data[field] === null) continue
    const excerpt = evidence[field] && normalize(evidence[field])
    if (!excerpt || !document.includes(excerpt) || (field !== 'currency' && !hasNumber(excerpt, data[field]))) {
      data[field] = null
    }
  }
  return data
}

function isRetryable(error) {
  const status = Number(error.status)
  return status === 408 || status === 429 || status >= 500 ||
    ['TimeoutError', 'AbortError', 'RequestTimeoutError', 'TypeError'].includes(error.name)
}

export async function analyzeDeck(text, generate) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let response
    try {
      response = await generate({
        contents: JSON.stringify({ document: text }),
        config: {
          systemInstruction: deckAnalysisPrompt,
          responseMimeType: 'application/json',
          responseJsonSchema,
          maxOutputTokens: 4500,
          abortSignal: AbortSignal.timeout(attemptMs),
          httpOptions: { timeout: attemptMs, retryOptions: { attempts: 1 } },
        },
      })
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (attempt === 1 && isRetryable(error)) {
        await delay(350)
        continue
      }
      throw new ApiError(502, 'AI_UNAVAILABLE', 'Deck analysis failed. Try again or complete the profile manually.')
    }

    let data
    try {
      data = JSON.parse(response.text)
    } catch {
      throw new ApiError(502, 'INVALID_EXTRACTION', 'The AI returned unreadable results. Try again or enter the information manually.')
    }
    const result = withEvidence.safeParse(data)
    if (!result.success) throw new ApiError(502, 'INVALID_EXTRACTION', 'The AI returned invalid business information. Try again or enter it manually.')
    return retainGroundedValues(text, result.data)
  }
}

