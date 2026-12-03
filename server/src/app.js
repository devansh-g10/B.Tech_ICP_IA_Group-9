import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { demoInvestor } from './ai/demoInvestor.js'
import { createGemini } from './ai/gemini.js'
import { apiRouter } from './routes/api.js'
import { createPitchAi } from './services/pitchAi.js'
import { createStage } from './services/stage.js'
import { ApiError } from './utils/http.js'

export function createApp(env, overrides = {}) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY_HOPS)
  app.use(helmet())
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }))

  const geminiEngine = createPitchAi(env, createGemini(env, { streamQuestions: true }))
  const demoEngine = createPitchAi(env, demoInvestor, { providerReady: true })
  const selectEngine = overrides.selectEngine ?? ((pitch) => (pitch?.demo || !env.GEMINI_API_KEY ? demoEngine : geminiEngine))
  const stage = overrides.stage ?? createStage(env, selectEngine)
  app.locals.stage = stage
  app.locals.selectEngine = selectEngine

  app.use('/api/v1', apiRouter(env, { ...overrides, stage, selectEngine }))
  app.use((req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'API route not found.')))
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      error = new ApiError(error.status, 'VALIDATION_ERROR', 'Invalid JSON body or request size.')
    }
    const known = error instanceof ApiError
    return res.status(known ? error.status : 500).json({
      success: false,
      error: {
        code: known ? error.code : 'INTERNAL_ERROR',
        message: known ? error.message : 'An unexpected error occurred.',
      },
    })
  })
  return app
}
