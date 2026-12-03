import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { apiRouter } from './routes/api.js'
import { ApiError } from './utils/http.js'

export function createApp(env, overrides) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY_HOPS)
  app.use(helmet())
  app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }))
  app.use((req, res, next) => {
    const origin = req.get('Origin')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== env.CLIENT_ORIGIN) {
      return next(new ApiError(403, 'ORIGIN_FORBIDDEN', 'This origin cannot submit requests.'))
    }
    next()
  })
  app.use(express.json({ limit: '16kb' }))
  app.use(cookieParser())
  app.use('/api/v1', apiRouter(env, overrides))
  app.use((req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'API route not found.')))
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.type === 'entity.parse.failed') error = new ApiError(400, 'INVALID_JSON', 'Provide valid JSON.')
    if (error.type === 'entity.too.large') error = new ApiError(413, 'BODY_TOO_LARGE', 'Request exceeds the size limit.')
    if (!(error instanceof ApiError)) {
      console.error('Unexpected API error', { name: error.name, code: error.code })
      error = new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.')
    }
    return res.status(error.status).json({
      success: false, error: { code: error.code, message: error.message, details: error.details },
    })
  })
  return app
}
