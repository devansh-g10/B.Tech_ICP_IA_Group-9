import { Router, json } from 'express'
import mongoose from 'mongoose'
import { ApiError, send } from '../utils/http.js'
import { requireFounder } from '../middlewares/founder.js'
import { acceptOffer } from '../services/accept-offer.js'
import { startupRouter } from './startups.js'
import cookieParser from 'cookie-parser'
import { sessionRouter } from './session.js'
import { arenaRouter } from './arena.js'

export function apiRouter(env, overrides) {
  const router = Router()
  router.use(cookieParser(env.JWT_SECRET), (req, res, next) => {
    req.sessionId = req.signedCookies.arena_session
    next()
  })
  router.use('/auth', sessionRouter(env))
  const legacyStartups = startupRouter(env)
  router.use('/startups', (req, res, next) => req.get('Authorization') ? legacyStartups(req, res, next) : next())
  router.use(arenaRouter(env, overrides))

  router.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!env.MONGODB_URI) return send(res, { database: 'disabled' })
    if (mongoose.connection.readyState !== 1) {
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.')
    }
    return send(res, { database: 'connected' })
  })

  router.post('/pitches/:id/offers/:offerId/respond', requireFounder(env.JWT_SECRET), json({ limit: '2kb' }),
    async (req, res) => {
      const { id, offerId } = req.params
      if (!mongoose.isObjectIdOrHexString(id) || !mongoose.isObjectIdOrHexString(offerId) ||
          req.body?.action !== 'ACCEPT' || Object.keys(req.body).length !== 1) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Provide valid pitch and offer IDs and the ACCEPT action.')
      }
      const connection = mongoose.connection
      if (connection.readyState !== 1) throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.')
      const outcome = await connection.transaction((session) => acceptOffer(connection.db, session, {
        pitchId: new mongoose.Types.ObjectId(id),
        offerId: new mongoose.Types.ObjectId(offerId),
        founderId: req.founderId,
      }))
      return send(res, outcome)
    })

  return router
}
