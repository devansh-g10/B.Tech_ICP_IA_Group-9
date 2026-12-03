import { Router } from 'express'
import { arenaRouter } from './arena.js'
import mongoose from 'mongoose'
import { rateLimit } from 'express-rate-limit'
import { authControllers } from '../controllers/auth.js'
import { authenticate, requireRole } from '../middlewares/auth.js'
import { validate } from '../middlewares/validate.js'
import { join, login, registration } from '../validators/auth.js'
import { ApiError, send } from '../utils/http.js'

export function apiRouter(env, overrides) {
  const router = Router()
  const handlers = authControllers(env)
  const signedIn = authenticate(env.JWT_SECRET)
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res, next) => next(new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.')),
  })

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  router.get('/health', (req, res) => {
    if (mongoose.connection.readyState !== 1) throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.')
    return send(res, { database: 'connected' })
  })
  router.post('/auth/register', limiter, validate(registration), handlers.register)
  router.post('/auth/login', limiter, validate(login), handlers.login)
  router.post('/auth/logout', handlers.logout)
  router.get('/auth/me', signedIn, handlers.me)
  for (const role of ['founder', 'host', 'admin']) {
    router.get('/auth/dashboard/' + role, signedIn, requireRole(role), (req, res) => send(res, { role }))
  }
  router.post('/audience/join', limiter, validate(join), handlers.join)
  router.use(arenaRouter(env, signedIn, overrides))
  return router
}
