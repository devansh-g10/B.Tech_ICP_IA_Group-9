import { Router } from 'express'
import { aiControllers, startAi, submitAi, pauseAi } from '../controllers/pitchAi.js'
import { createPitchAi } from '../services/pitchAi.js'
import { rateLimit } from 'express-rate-limit'
import { requireAudience, requireRole } from '../middlewares/auth.js'
import { validate } from '../middlewares/validate.js'
import * as schema from '../validators/arena.js'
import { startupControllers } from '../controllers/startups.js'
import { eventControllers } from '../controllers/events.js'
import { pitchControllers } from '../controllers/pitches.js'
import { audienceControllers } from '../controllers/audience.js'
import { createGemini } from '../ai/gemini.js'
import { createDeckStorage } from '../services/deckStorage.js'
import { ApiError } from '../utils/http.js'

export function arenaRouter(env, signedIn, overrides) {
  const router = Router()
  const startup = startupControllers({
    storage: overrides?.storage ?? createDeckStorage(env),
    generate: overrides?.generate ?? createGemini(env),
  })
  const engine = createPitchAi(env, overrides?.investorGenerate ?? createGemini(env), {
    providerReady: Boolean(env.GEMINI_API_KEY || overrides?.investorGenerate),
  })
  const ai = aiControllers(engine)
  const event = eventControllers(env)
  const founder = requireRole('founder')
  const host = requireRole('host')
  const participant = requireRole('founder', 'host')
  const audience = requireAudience(env.JWT_SECRET)
  const deckLimiter = rateLimit({
    windowMs: 60000, limit: 8, keyGenerator: (req) => req.user.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res, next) => next(new ApiError(429, 'DECK_LIMIT', 'Too many deck requests. Try again in a minute.')),
  })

  for (const name of ['startupId', 'eventId', 'pitchId']) {
    router.param(name, (req, res, next, value) => {
      if (!schema.id.safeParse(value).success) return next(new ApiError(400, 'INVALID_ID', 'Invalid record ID.'))
      next()
    })
  }

  router.get('/startups', signedIn, founder, startup.list)
  router.post('/startups', signedIn, founder, validate(schema.startupProfile), startup.create)
  router.get('/startups/:startupId', signedIn, founder, startup.detail)
  router.patch('/startups/:startupId', signedIn, founder, validate(schema.startupProfile.extend(schema.confirmStartup.shape)), startup.edit)
  router.delete('/startups/:startupId', signedIn, founder, startup.remove)
  router.post('/startups/:startupId/confirm', signedIn, founder, validate(schema.confirmStartup), startup.confirm)
  router.post('/startups/:startupId/deck', signedIn, founder, deckLimiter, startup.upload)
  router.get('/startups/:startupId/deck', signedIn, founder, startup.download)
  router.post('/startups/:startupId/deck/analyze', signedIn, founder, deckLimiter, startup.analyze)

  router.get('/sharks', signedIn, participant, event.sharks)
  router.get('/events', signedIn, host, event.list)
  router.post('/events', signedIn, host, validate(schema.eventDetails), event.create)
  router.get('/events/:eventId', signedIn, host, event.detail)
  router.patch('/events/:eventId', signedIn, host, validate(schema.eventDetails), event.edit)
  router.patch('/events/:eventId/status', signedIn, host, validate(schema.eventStatus), event.status)
  router.get('/events/:eventId/eligible-startups', signedIn, host, event.eligible)
  router.post('/events/:eventId/pitches', signedIn, host, validate(schema.schedulePitch), event.schedule)
  router.patch('/events/:eventId/pitches/:pitchId', signedIn, host, validate(schema.reschedulePitch), event.reschedule)
  router.delete('/events/:eventId/pitches/:pitchId', signedIn, host, event.cancel)

  router.get('/pitches', signedIn, founder, pitchControllers.list)
  router.post('/pitches/practice', signedIn, founder, validate(schema.practicePitch), pitchControllers.createPractice)
  router.get('/pitches/:pitchId', signedIn, participant, pitchControllers.detail)
  router.patch('/pitches/:pitchId/phase', signedIn, participant, validate(schema.transitionPitch), (req, res) => pitchControllers.transition(req, res, engine))
  router.get('/pitches/:pitchId/ai', signedIn, participant, ai.session)
  router.post('/pitches/:pitchId/ai/start', signedIn, founder, validate(startAi), ai.start)
  router.post('/pitches/:pitchId/ai/submit', signedIn, participant, validate(submitAi), ai.submit)
  router.patch('/pitches/:pitchId/ai/pause', signedIn, participant, validate(pauseAi), ai.pause)
  router.post('/pitches/:pitchId/ai/recover', signedIn, participant, ai.recover)
  router.get('/audience/session', audience, audienceControllers.session)
  router.get('/audience/pitches/:pitchId', audience, audienceControllers.lobby)
  return router
}

