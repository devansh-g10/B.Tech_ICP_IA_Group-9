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
    const { startup: id, panel: entries } = req.validated
    await ownedStartup(req.user, id)
    const startup = await eligibleStartup(id, req.user.id)
    const panel = await buildPanel(entries)
    const pitch = await Pitch.create({
      founder: req.user.id, startup: startup.id, startupName: startup.name, mode: 'practice', panel,
    })
    return send(res, pitch, 201)
  },
  detail: async (req, res) => send(res, await findPitch(req.user, req.params.pitchId)),
  transition: async (req, res, engine) => {
    const { expectedPhase, phase } = req.validated
    const pitch = await findPitch(req.user, req.params.pitchId)
    if (pitch.mode === 'live' && req.user.role !== 'host') {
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
    const result = engine && expectedPhase === 'QNA' && phase === 'OFFERS'
      ? await engine.manualQnaTransition(pitch, advance) : await advance()
    return send(res, result)
  },
}

