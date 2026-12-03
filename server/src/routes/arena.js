import { Router, json } from 'express'
import { GoogleGenAI } from '@google/genai'
import { z } from 'zod'
import { adminControllers } from '../controllers/admin.js'
import { audienceControllers } from '../controllers/audience.js'
import { authControllers } from '../controllers/auth.js'
import { eventControllers } from '../controllers/events.js'
import { aiControllers, pauseAi, startAi, submitAi } from '../controllers/pitchAi.js'
import { pitchControllers as pitches } from '../controllers/pitches.js'
import { scorecardControllers } from '../controllers/scorecard.js'
import { startupControllers } from '../controllers/startups.js'
import { requireAudience } from '../middlewares/auth.js'
import { adviseCounter } from '../services/coach.js'
import { createDeckStorage } from '../services/deckStorage.js'
import { createStage } from '../services/stage.js'
import { ApiError, send } from '../utils/http.js'
import * as schemas from '../validators/arena.js'
import { createAuthenticated } from './session.js'

const joinCode = z.strictObject({ code: z.string().trim().min(4).max(12).transform(s => s.toUpperCase()) })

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
  const authGuard = createAuthenticated(env)
  const roles = (...allowed) => [authGuard, (req, res, next) => {
    if (!allowed.includes(req.user.role)) throw new ApiError(403, 'FORBIDDEN', 'Role does not have access.')
    res.set('Cache-Control', 'no-store')
    next()
  }]

  const startups = startupControllers({
    storage: overrides.storage || createDeckStorage(env),
    generate: overrides.generate || (payload => {
      if (!env.GEMINI_API_KEY) throw new ApiError(503, 'AI_UNAVAILABLE', 'Configure Gemini for deck analysis.')
      return new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }).models.generateContent({ ...payload, model: env.GEMINI_MODEL })
    }),
  })
  const events = eventControllers(env)
  const auth = authControllers(env)
  const admin = adminControllers(env)
  const selectEngine = overrides.selectEngine ?? (() => overrides.engine)
  const stage = overrides.stage ?? createStage(env, selectEngine)
  const ai = aiControllers({
    session: (pitch) => selectEngine(pitch).session(pitch),
    start: (pitch, text) => selectEngine(pitch).start(pitch, text),
    submit: (pitch, command) => selectEngine(pitch).submit(pitch, command),
    recover: (pitch) => selectEngine(pitch).recover(pitch),
  })

  const founder = roles('founder'), host = roles('host'), participant = roles('host', 'founder'), adminOnly = roles('admin')
  for (const key of ['startupId', 'eventId', 'pitchId', 'sharkId']) {
    router.param(key, (req, res, next, value) =>
      next(schemas.id.safeParse(value).success ? undefined : new ApiError(400, 'INVALID_ID', 'Invalid record ID.')))
  }

  router.post('/audience/join', body(joinCode), auth.join)
  router.get('/audience/session', requireAudience(env.JWT_SECRET), audienceControllers.session)
  router.get('/audience/pitches/:pitchId', requireAudience(env.JWT_SECRET), audienceControllers.lobby)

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
    (req, res) => pitches.transition(req, res, overrides.engine ?? selectEngine({})))

  router.get('/pitches/:pitchId/ai', participant, ai.session)
  router.post('/pitches/:pitchId/ai/start', founder, body(startAi), ai.start)
  router.post('/pitches/:pitchId/ai/submit', participant, body(submitAi), ai.submit)
  router.patch('/pitches/:pitchId/ai/pause', participant, body(pauseAi), ai.pause)
  router.post('/pitches/:pitchId/ai/recover', participant, ai.recover)

  router.post('/pitches/:pitchId/stage/actions/:action', participant, json({ limit: '32kb' }), async (req, res) => {
    const result = await stage.act(req.params.pitchId, req.user, req.params.action, req.body ?? {})
    const live = req.app.locals.live
    if (live) {
      if (req.params.action === 'audience:react') live.broadcastReaction(req.params.pitchId, result)
      else if (req.params.action === 'audience:vote') live.publishPoll(req.params.pitchId, result)
      else void live.publish(req.params.pitchId)
    }
    return send(res, result)
  })

  router.get('/pitches/:pitchId/scorecard', participant, scorecardControllers.detail)
  router.get('/pitches/:pitchId/scorecard.pdf', participant, scorecardControllers.pdf)
  router.post('/pitches/:pitchId/coach', founder, body(z.strictObject({ offerId: schemas.id })),
    async (req, res) => send(res, await adviseCounter(req.user, req.params.pitchId, req.validated.offerId, env)))

  const event = '/events/:eventId'
  router.get('/events', host, events.list)
  router.post('/events', host, body(schemas.eventDetails), events.create)
  router.get(event, host, events.detail)
  router.get(event + '/leaderboard', host, events.leaderboard)
  router.patch(event, host, body(schemas.eventDetails), events.edit)
  router.patch(event + '/status', host, body(schemas.eventStatus), events.status)
  router.get(event + '/eligible-startups', host, events.eligible)
  router.post(event + '/pitches', host, body(schemas.schedulePitch), events.schedule)
  router.patch(event + '/pitches/:pitchId', host, body(schemas.reschedulePitch), events.reschedule)
  router.delete(event + '/pitches/:pitchId', host, events.cancel)

  router.get('/admin/sharks', adminOnly, admin.sharks)
  router.put('/admin/sharks/:sharkId', adminOnly, json({ limit: '16kb' }), admin.updateShark)
  router.post('/admin/sharks/:sharkId/test', adminOnly, json({ limit: '8kb' }), admin.testShark)
  router.get('/admin/costs', adminOnly, admin.costs)

  return router
}
