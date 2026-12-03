import { Router, json } from 'express'
import multer from 'multer'
import mongoose from 'mongoose'
import { rateLimit } from 'express-rate-limit'
import { requireFounder } from '../middlewares/founder.js'
import { extractProfile, profileSchema, readDeck } from '../services/deck-profile.js'
import { ApiError, send } from '../utils/http.js'

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 ** 2, files: 1, fields: 0 } }).single('deck')
const projection = { profile: 1, evidence: 1, aiProfileConfirmed: 1, revision: 1, deckName: 1 }

export function startupRouter(env) {
  const router = Router()
  router.use(requireFounder(env.JWT_SECRET), (req, res, next) => {
    if (mongoose.connection.readyState !== 1) throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.')
    req.startups = mongoose.connection.db.collection('startups')
    next()
  })
  router.post('/', async (req, res) => {
    const draft = { ownerId: req.founderId, revision: 0, aiProfileConfirmed: false }
    const { insertedId } = await req.startups.insertOne(draft)
    return send(res, { _id: insertedId, revision: 0 }, 201)
  })
  router.param('id', async (req, res, next, id) => {
    if (!mongoose.isObjectIdOrHexString(id)) throw new ApiError(400, 'INVALID_ID', 'Invalid startup ID.')
    req.ownerFilter = { _id: new mongoose.Types.ObjectId(id), ownerId: req.founderId }
    const draft = await req.startups.findOne(req.ownerFilter, { projection })
    if (!draft) throw new ApiError(404, 'NOT_FOUND', 'Startup not found.')
    req.draft = draft
    next()
  })
  router.get('/:id', (req, res) => send(res, req.draft))

  function requireRevision(req, res, next) {
    if (req.get('If-Match') !== '"' + req.draft.revision + '"') {
      throw new ApiError(409, 'STALE_PROFILE', 'This profile changed. Reload before editing.')
    }
    next()
  }
  async function save(req, res, update) {
    const draft = await req.startups.findOneAndUpdate(
      { ...req.ownerFilter, revision: req.draft.revision },
      { $set: update, $inc: { revision: 1 } }, { returnDocument: 'after', projection },
    )
    if (!draft) throw new ApiError(409, 'STALE_PROFILE', 'This profile changed. Reload before editing.')
    return send(res, draft)
  }
  router.post('/:id/deck', requireRevision, rateLimit({ windowMs: 60000, limit: 6,
    keyGenerator: req => req.founderId.toString(), message: { success: false, error: { code: 'RATE_LIMIT', message: 'Retry in one minute.' } } }),
    (req, res, next) => {
      if (!env.GEMINI_API_KEY) throw new ApiError(503, 'AI_UNAVAILABLE', 'Deck extraction is not configured.')
      upload(req, res, err => next(err ? new ApiError(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
        'INVALID_UPLOAD', 'Upload one PDF of up to 15 MB.') : undefined))
    }, async (req, res) => {
      const deckText = await readDeck(req.file?.buffer)
      const extracted = await extractProfile(deckText, env)
      return save(req, res, { ...extracted, deckText, deckPdf: req.file.buffer, deckName: req.file.originalname,
        aiProfileConfirmed: false, confirmedAt: null })
    })
  router.post('/:id/confirm', requireRevision, json({ limit: '8kb' }), async (req, res) => {
    if (!req.draft.deckName) throw new ApiError(409, 'DECK_REQUIRED', 'Upload a deck before confirmation.')
    const result = profileSchema.safeParse(req.body)
    if (!result.success) throw new ApiError(400, 'INVALID_PROFILE', 'Check the profile field: ' + result.error.issues[0].path.join('.'))
    const p = result.data
    return save(req, res, { profile: p, name: p.name, sector: p.sector, stage: p.stage,
      'metrics.monthlyRevenue': p.monthlyRevenue, 'metrics.grossMarginPct': p.grossMarginPct, 'metrics.users': p.users,
      ask: { amount: p.askAmount, equityPct: p.equityPct }, aiProfileConfirmed: true, confirmedAt: new Date() })
  })
  return router
}
