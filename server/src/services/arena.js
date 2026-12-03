import { randomBytes } from 'node:crypto'
import { Event, Pitch, Shark, Startup } from '../models/index.js'
import { ApiError } from '../utils/http.js'

export async function ownedStartup(user, id) {
  const startup = await Startup.findOne({ _id: id, founder: user.id, deletedAt: null }).select('+deck')
  if (!startup) throw new ApiError(404, 'STARTUP_NOT_FOUND', 'Startup not found.')
  return startup
}

export function startupView(startup) {
  const { _id, __v, deck, deletedAt, ...data } = startup.toObject()
  return {
    id: String(_id), ...data,
    pitchDeckUrl: deck ? '/api/v1/startups/' + _id + '/deck' : null,
    deckFilename: deck?.filename ?? null,
  }
}

export async function eligibleStartup(id, founder) {
  const filter = { _id: id, deletedAt: null, confirmationStatus: 'confirmed' }
  if (founder) filter.founder = founder
  const startup = await Startup.findOne(filter).select('name founder')
  if (!startup) throw new ApiError(409, 'STARTUP_INELIGIBLE', 'Select an eligible, confirmed startup.')
  return startup
}

export async function buildPanel(entries) {
  const sharks = await Shark.find({ _id: { $in: entries.map(({ shark }) => shark) } }).select('name')
  const names = new Map(sharks.map(({ id, name }) => [id, name]))
  if (sharks.length !== 5) throw new ApiError(400, 'INVALID_PANEL', 'Select five seeded sharks.')
  return entries.map(({ shark, initialBudget }) => ({
    shark, name: names.get(shark.toLowerCase()), initialBudget, remainingBudget: initialBudget,
  }))
}

export async function ownedEvent(user, id) {
  const event = await Event.findOne({ _id: id, host: user.id })
  if (!event) throw new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found.')
  return event
}

export async function createEvent(user, input) {
  const panel = await buildPanel(input.panel)
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const code = randomBytes(5).toString('hex').toUpperCase()
    try {
      return await Event.create({ ...input, panel, code, host: user.id })
    } catch (error) {
      if (error.code !== 11000 || !error.keyPattern?.code || attempt === 3) throw error
    }
  }
}

export function ensureEventOpen(event) {
  if (event.status === 'ended') throw new ApiError(409, 'EVENT_ENDED', 'This event has ended.')
}

export function ensureSlot(event, scheduledAt) {
  if (scheduledAt < new Date() || (event.startsAt && scheduledAt < event.startsAt)) {
    throw new ApiError(400, 'INVALID_SLOT', 'Choose a future slot on or after the event start.')
  }
}

export async function saveSlot(save) {
  try {
    return await save()
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'SLOT_CONFLICT', 'That slot or startup is already scheduled for this event.')
    throw error
  }
}

export async function findPitch(user, id) {
  const filter = { _id: id }
  if (user.role === 'founder') {
    filter.founder = user.id
    // Earlier records derive the founder from their startup.
    const legacy = await Pitch.findOne({ _id: id, founder: null }).select('startup')
    if (legacy && await Startup.exists({ _id: legacy.startup, founder: user.id })) delete filter.founder
  } else {
    const stored = await Pitch.findById(id).select('event')
    if (!stored?.event) throw new ApiError(404, 'PITCH_NOT_FOUND', 'Pitch not found.')
    await ownedEvent(user, stored.event)
    filter.event = stored.event
  }
  const pitch = await Pitch.findOne(filter)
  if (!pitch) throw new ApiError(404, 'PITCH_NOT_FOUND', 'Pitch not found.')
  return pitch
}

