import { GoogleGenAI } from '@google/genai'
import { ApiError } from '../utils/http.js'

export function createGemini(env, { streamQuestions = false } = {}) {
  const client = env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }) : null
  return async (request) => {
    if (!client) throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Deck analysis is unavailable. You can complete the profile manually.')
    if (streamQuestions && request.config?.systemInstruction?.includes('Current task: question.')) {
      const stream = await client.models.generateContentStream({ ...request, model: env.GEMINI_MODEL })
      let text = ''
      let usageMetadata
      for await (const chunk of stream) {
        text += chunk.text ?? ''
        usageMetadata = chunk.usageMetadata ?? usageMetadata
      }
      return { text, usageMetadata }
    }
    return client.models.generateContent({
      ...request, model: env.GEMINI_MODEL,
    })
  }
}

