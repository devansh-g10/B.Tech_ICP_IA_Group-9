import { Router } from 'express'
import mongoose from 'mongoose'
import { ApiError, send } from '../utils/http.js'

export function apiRouter(env) {
  const router = Router()

  router.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!env.MONGODB_URI) return send(res, { database: 'disabled' })
    if (mongoose.connection.readyState !== 1) {
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.')
    }
    return send(res, { database: 'connected' })
  })

  return router
}
