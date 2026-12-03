import QRCode from 'qrcode'
import { findPersona, personaSlugs } from '../ai/personas/panel.js'
import { Event, Pitch, Shark, Startup } from '../models/index.js'
import { buildPanel, createEvent, eligibleStartup, ensureEventOpen, ensureSlot, ownedEvent, saveSlot } from '../services/arena.js'
import { ApiError, send } from '../utils/http.js'

export function eventControllers(env) {
  return {
    sharks: async (req, res) => {
      const configured = await Shark.find({ slug: { $in: personaSlugs } }).select('name specialty slug').sort('name').lean()
      const sharks = configured.length === 5 ? configured : await Shark.find().select('name specialty slug').sort('name').lean()
      return send(res, sharks.map((shark) => ({ ...shark, defaultBudget: findPersona(shark.slug)?.defaultBudget ?? 100000 })))
    },
    list: async (req, res) => send(res, await Event.find({ host: req.user.id }).sort('startsAt')),
    create: async (req, res) => send(res, await createEvent(req.user, req.validated), 201),
    detail: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      const pitches = await Pitch.find({ event: event.id })
        .select('startup startupName scheduledAt phase status').sort('scheduledAt')
      const joinUrl = new URL('/join', env.CLIENT_ORIGIN)
      joinUrl.searchParams.set('code', event.code)
      return send(res, {
        event, pitches, joinUrl: joinUrl.href,
        qrCode: await QRCode.toDataURL(joinUrl.href, { width: 240, margin: 3, errorCorrectionLevel: 'M' }),
      })
    },
    edit: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      ensureEventOpen(event)
      const { panel, ...details } = req.validated
      if (await Pitch.exists({ event: event.id, scheduledAt: { $lt: details.startsAt }, phase: 'LOBBY' })) {
        throw new ApiError(409, 'EVENT_SLOT_CONFLICT', 'Move existing lobby slots before changing the event start.')
      }
      const samePanel = panel.every(({ shark, initialBudget }, index) =>
        event.panel[index]?.shark.toString() === shark.toLowerCase() && event.panel[index]?.initialBudget === initialBudget)
      if (event.status === 'live' && !samePanel) {
        throw new ApiError(409, 'PANEL_LOCKED', 'The panel and budgets lock when the event goes live.')
      }
      if (event.status === 'draft') details.panel = await buildPanel(panel)
      const updated = await Event.findOneAndUpdate(
        { _id: event.id, status: event.status, updatedAt: event.updatedAt },
        { $set: details }, { returnDocument: 'after', runValidators: true },
      )
      if (!updated) throw new ApiError(409, 'STALE_EVENT', 'This event changed. Refresh and try again.')
      return send(res, updated)
    },
    status: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      const { status } = req.validated
      const previous = status === 'live' ? 'draft' : 'live'
      if (event.status !== previous) throw new ApiError(409, 'INVALID_EVENT_STATUS', 'The event cannot move to that status.')
      if (status === 'live' && (!event.startsAt || event.panel.length !== 5)) {
        throw new ApiError(409, 'EVENT_INCOMPLETE', 'Set the event time and five-shark panel before going live.')
      }
      const updated = await Event.findOneAndUpdate(
        { _id: event.id, status: previous, updatedAt: event.updatedAt }, { $set: { status } },
        { returnDocument: 'after' },
      )
      if (!updated) throw new ApiError(409, 'STALE_EVENT', 'This event changed. Refresh and try again.')
      return send(res, updated)
    },
    eligible: async (req, res) => {
      await ownedEvent(req.user, req.params.eventId)
      const startups = await Startup.find({ deletedAt: null, confirmationStatus: 'confirmed' })
        .select('name industry sector').sort('name')
      return send(res, startups)
    },
    schedule: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      ensureEventOpen(event)
      const { startup: id, scheduledAt } = req.validated
      ensureSlot(event, scheduledAt)
      const startup = await eligibleStartup(id)
      if (event.panel.length !== 5) throw new ApiError(409, 'EVENT_INCOMPLETE', 'Configure the event panel before scheduling.')
      const pitch = await saveSlot(() => Pitch.create({
        founder: startup.founder, startup: startup.id, startupName: startup.name,
        event: event.id, scheduledAt, panel: event.panel.toObject(), mode: 'live',
      }))
      return send(res, pitch, 201)
    },
    reschedule: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      ensureEventOpen(event)
      const { scheduledAt } = req.validated
      ensureSlot(event, scheduledAt)
      const pitch = await saveSlot(() => Pitch.findOneAndUpdate(
        { _id: req.params.pitchId, event: event.id, phase: 'LOBBY' },
        { $set: { scheduledAt } }, { returnDocument: 'after' },
      ))
      if (!pitch) throw new ApiError(404, 'LOBBY_NOT_FOUND', 'Scheduled lobby not found.')
      return send(res, pitch)
    },
    cancel: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      const pitch = await Pitch.findOneAndDelete({ _id: req.params.pitchId, event: event.id, phase: 'LOBBY' })
      if (!pitch) throw new ApiError(404, 'LOBBY_NOT_FOUND', 'Scheduled lobby not found.')
      return send(res, null)
    },
    leaderboard: async (req, res) => {
      const event = await ownedEvent(req.user, req.params.eventId)
      const pitches = await Pitch.find({ event: event.id, phase: { $in: ['DEAL', 'NO_DEAL', 'CLOSED'] } })
        .select('startupName phase offers finalOutcome').lean()
      const board = pitches.map((pitch) => {
        const offer = pitch.finalOutcome?.offer ? pitch.offers.find((o) => String(o._id) === String(pitch.finalOutcome.offer)) : null
        const valuation = offer && offer.equity > 0 ? Math.round(offer.amount / (offer.equity / 100)) : 0
        return {
          pitchId: String(pitch._id),
          startupName: pitch.startupName ?? 'Startup pitch',
          outcome: pitch.finalOutcome?.type ?? pitch.phase,
          amount: offer?.amount ?? 0,
          equity: offer?.equity ?? 0,
          valuation,
        }
      }).sort((a, b) => b.valuation - a.valuation || b.amount - a.amount)
      return send(res, { eventTitle: event.title, entries: board })
    },
  }
}

