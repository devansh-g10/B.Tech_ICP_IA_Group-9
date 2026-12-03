import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Startup } from '../models/index.js'
import { readDeckUpload } from '../middlewares/pdfUpload.js'
import { analyzeDeck } from '../services/deckAnalysis.js'
import { extractPdfText, maxPdfBytes } from '../services/pdf.js'
import { ownedStartup, startupView } from '../services/arena.js'
import { ApiError, send } from '../utils/http.js'

const resetReview = { confirmationStatus: 'draft', confirmedAt: null }

async function saveRevision(startup, update) {
  const revision = startup.$isDefault('revision') ? { $exists: false } : startup.revision
  const result = await Startup.findOneAndUpdate(
    { _id: startup.id, deletedAt: null, revision },
    { ...update, $inc: { revision: 1 } },
    { returnDocument: 'after', runValidators: true },
  ).select('+deck')
  if (!result) throw new ApiError(409, 'STALE_STARTUP', 'This profile changed. Refresh and try again.')
  return result
}

function checkRevision(startup, revision) {
  if (revision !== startup.revision) throw new ApiError(409, 'STALE_STARTUP', 'This profile changed. Refresh and try again.')
}

function checkDeck(startup) {
  if (!startup.deck) throw new ApiError(404, 'DECK_NOT_FOUND', 'No deck has been uploaded.')
  return startup.deck
}

async function readStoredDeck(stream) {
  const chunks = []
  let size = 0
  try {
    for await (const chunk of stream) {
      size += chunk.length
      if (size > maxPdfBytes) throw new Error('Stored file exceeds size limit')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks, size)
  } catch {
    throw new ApiError(502, 'DECK_DOWNLOAD_FAILED', 'The stored deck could not be read. Try again.')
  }
}

export function startupControllers({ storage, generate }) {
  let activeDeckOperations = 0

  function handleDeckOperation(handler) {
    return async (req, res) => {
      const startup = await ownedStartup(req.user, req.params.startupId)
      if (activeDeckOperations >= 2) throw new ApiError(503, 'DECK_BUSY', 'Deck processing is busy. Try again shortly.')
      activeDeckOperations += 1
      try {
        return await handler(req, res, startup)
      } finally {
        activeDeckOperations -= 1
      }
    }
  }

  async function cleanup(asset) {
    if (!asset) return
    try {
      await storage.remove(asset)
    } catch {
      console.warn('Private deck cleanup pending for asset:', asset)
    }
  }

  return {
    list: async (req, res) => {
      const startups = await Startup.find({ founder: req.user.id, deletedAt: null })
        .select('-extractedInfo +deck').sort({ updatedAt: -1 })
      return send(res, startups.map(startupView))
    },
    create: async (req, res) => {
      const startup = await Startup.create({ ...req.validated, founder: req.user.id })
      return send(res, startupView(startup), 201)
    },
    detail: async (req, res) => send(res, startupView(await ownedStartup(req.user, req.params.startupId))),
    edit: async (req, res) => {
      const startup = await ownedStartup(req.user, req.params.startupId)
      const { revision, ...profile } = req.validated
      checkRevision(startup, revision)
      const saved = await saveRevision(startup, { $set: { ...profile, ...resetReview } })
      return send(res, startupView(saved))
    },
    confirm: async (req, res) => {
      const startup = await ownedStartup(req.user, req.params.startupId)
      checkRevision(startup, req.validated.revision)
      if (!startup.summary) throw new ApiError(400, 'DESCRIPTION_REQUIRED', 'Add a business description before confirming.')
      const saved = await saveRevision(startup, { $set: { confirmationStatus: 'confirmed', confirmedAt: new Date() } })
      return send(res, startupView(saved))
    },
    remove: async (req, res) => {
      const startup = await ownedStartup(req.user, req.params.startupId)
      const privateFields = [
        'deck', 'extractedInfo', 'summary', 'industry', 'sector', 'stage', 'monthlyRevenue', 'grossMargin',
        'customers', 'growthMetrics', 'businessModel', 'fundingAsk', 'equityOffered', 'currency',
      ]
      await saveRevision(startup, {
        $set: { ...resetReview, deletedAt: new Date() },
        $unset: Object.fromEntries(privateFields.map((field) => [field, 1])),
      })
      await cleanup(startup.deck?.asset)
      return send(res, null)
    },
    upload: handleDeckOperation(async (req, res, startup) => {
      const file = await readDeckUpload(req, res)
      await extractPdfText(file.buffer)
      const asset = 'arena-decks/' + randomUUID() + '.pdf'
      const stem = file.originalname.slice(0, -4).replace(/[^a-zA-Z0-9 ._-]/g, '_').trim().slice(0, 140)
      let saved
      try {
        await storage.upload(file.buffer, asset)
        saved = await saveRevision(startup, {
          $set: { deck: { asset, filename: (stem || 'pitch-deck') + '.pdf', uploadedAt: new Date() }, extractedInfo: null, ...resetReview },
        })
      } catch (error) {
        // A disconnected database client may not know whether its write committed.
        if (error instanceof ApiError) await cleanup(asset)
        else {
          try {
            const stored = await Startup.exists({ _id: startup.id, 'deck.asset': asset })
            if (!stored) await cleanup(asset)
          } catch {
            console.warn('Private deck association needs verification for asset:', asset)
          }
        }
        throw error
      }
      await cleanup(startup.deck?.asset)
      return send(res, startupView(saved), 201)
    }),
    download: async (req, res) => {
      const deck = checkDeck(await ownedStartup(req.user, req.params.startupId))
      const body = await storage.download(deck.asset)
      res.attachment(deck.filename).type('application/pdf')
      await pipeline(Readable.fromWeb(body), res)
    },
    analyze: handleDeckOperation(async (req, res, startup) => {
      const deck = checkDeck(startup)
      const buffer = await readStoredDeck(await storage.download(deck.asset))
      const text = await extractPdfText(buffer)
      const extractedInfo = await analyzeDeck(text, generate)
      const saved = await saveRevision(startup, { $set: { extractedInfo, ...resetReview } })
      return send(res, startupView(saved))
    }),
  }
}

