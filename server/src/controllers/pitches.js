import { Event, Pitch, Startup } from '../models/index.js'
import { buildPanel, eligibleStartup, findPitch, ownedStartup } from '../services/arena.js'
import { advancePitch } from '../services/pitchState.js'
import { ApiError, send } from '../utils/http.js'

export const pitchControllers = {
  list: async (req, res) => {
    const startups = await Startup.find({ founder: req.user.id }).distinct('_id')
    const pitches = await Pitch.find({
      $or: [{ founder: req.user.id }, { founder: null, startup: { $in: startups } }],
    }).select('startup startupName event mode phase scheduledAt').sort('-createdAt')
    return send(res, pitches)
  },
  createPractice: async (req, res) => {
    const { startup: id, panel: entries, difficulty } = req.validated
    await ownedStartup(req.user, id)
    const startup = await eligibleStartup(id, req.user.id)
    const panel = await buildPanel(entries)
    const pitch = await Pitch.create({
      founder: req.user.id, startup: startup.id, startupName: startup.name, mode: 'practice', difficulty, panel,
    })
    return send(res, pitch, 201)
  },
  detail: async (req, res) => send(res, await findPitch(req.user, req.params.pitchId)),
  transition: async (req, res, engine) => send(res, await transitionPitch(req.user, req.params.pitchId, req.validated, engine)),
}

export async function transitionPitch(user, pitchId, { expectedPhase, phase }, engine) {
    const pitch = await findPitch(user, pitchId)
    if (phase === 'DEAL') throw new ApiError(409, 'SETTLEMENT_REQUIRED', 'Accept the offer through the negotiation service.')
    if (pitch.pausedAt) throw new ApiError(409, 'STAGE_PAUSED', 'Resume the stage before moving phases.')
    if (pitch.mode === 'live' && user.role !== 'host') {
      throw new ApiError(403, 'HOST_REQUIRED', 'Only the host can advance a live pitch.')
    }
    let panel
    if (pitch.phase === 'LOBBY' && phase === 'PITCH') {
      await eligibleStartup(pitch.startup, pitch.founder)
      if (pitch.mode === 'live') {
        const event = await Event.findOne({ _id: pitch.event, status: 'live' })
        if (!event) throw new ApiError(409, 'EVENT_NOT_LIVE', 'Open the event to start this pitch.')
        if (event.panel.length !== 5) throw new ApiError(409, 'EVENT_INCOMPLETE', 'The event needs five sharks.')
        panel = event.panel.toObject()
      }
    }
    const advance = () => advancePitch(pitch, expectedPhase, phase, panel)
    const result = expectedPhase === 'QNA' && phase === 'OFFERS'
      ? await engine.manualQnaTransition(pitch, advance) : await advance()
    return result
}

