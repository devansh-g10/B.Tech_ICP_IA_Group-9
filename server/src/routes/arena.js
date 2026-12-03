import { Router, json } from 'express'
import { GoogleGenAI } from '@google/genai'
import { startupControllers } from '../controllers/startups.js'
import { pitchControllers as pitches } from '../controllers/pitches.js'
import { eventControllers } from '../controllers/events.js'
import { createDeckStorage } from '../services/deckStorage.js'
import { ApiError } from '../utils/http.js'
import { authenticated } from './session.js'
import * as schemas from '../validators/arena.js'

function roles(...allowed) {
  return [authenticated, (req, res, next) => {
    if (!allowed.includes(req.user.role)) throw new ApiError(403, 'FORBIDDEN', 'Role does not have access.')
    res.set('Cache-Control', 'no-store')
    next()
  }]
}
function body(schema) {
  return [json({ limit: '32kb' }), (req, res, next) => {
    const result = schema.safeParse(req.body)
    if (!result.success) throw new ApiError(400, 'VALIDATION_ERROR', result.error.issues[0].message)
    req.validated = result.data
    next()
  }]
}
export function arenaRouter(env, overrides = {}) {
  const router = Router()
  const startups = startupControllers({
    storage: overrides.storage || createDeckStorage(env),
    generate: overrides.generate || (payload => {
      if (!env.GEMINI_API_KEY) throw new ApiError(503, 'AI_UNAVAILABLE', 'Configure Gemini for deck analysis.')
      return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }).models.generateContent({ ...payload, model: env.GEMINI_MODEL })
    }),
  })
  const events = eventControllers(env)
  const founder = roles('founder'), host = roles('host'), participant = roles('host', 'founder')
  for (const key of ['startupId', 'eventId', 'pitchId']) router.param(key, (req, res, next, value) =>
    next(schemas.id.safeParse(value).success ? undefined : new ApiError(400, 'INVALID_ID', 'Invalid record ID.')))
  router.get('/startups', founder, startups.list)
  router.post('/startups', founder, body(schemas.startupProfile), startups.create)
  const profile = '/startups/:startupId'
  router.get(profile, founder, startups.detail)
  router.patch(profile, founder, body(schemas.startupProfile.extend(schemas.confirmStartup.shape)), startups.edit)
  router.delete(profile, founder, startups.remove)
  router.post(profile + '/confirm', founder, body(schemas.confirmStartup), startups.confirm)
  router.post(profile + '/deck', founder, startups.upload)
  router.get(profile + '/deck', founder, startups.download)
  router.post(profile + '/deck/analyze', founder, startups.analyze)
  router.get('/sharks', events.sharks)
  router.get('/pitches', founder, pitches.list)
  router.post('/pitches/practice', founder, body(schemas.practicePitch), pitches.createPractice)
  router.get('/pitches/:pitchId', participant, pitches.detail)
  router.patch('/pitches/:pitchId/phase', participant, body(schemas.transitionPitch),
    (req, res) => pitches.transition(req, res, overrides.engine))
  const event = '/events/:eventId'
  router.get('/events', host, events.list)
  router.post('/events', host, body(schemas.eventDetails), events.create)
  router.get(event, host, events.detail)
  router.patch(event, host, body(schemas.eventDetails), events.edit)
  router.patch(event + '/status', host, body(schemas.eventStatus), events.status)
  router.get(event + '/eligible-startups', host, events.eligible)
  router.post(event + '/pitches', host, body(schemas.schedulePitch), events.schedule)
  router.patch(event + '/pitches/:pitchId', host, body(schemas.reschedulePitch), events.reschedule)
  router.delete(event + '/pitches/:pitchId', host, events.cancel)
  return router
}
