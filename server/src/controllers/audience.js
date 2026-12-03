import { Pitch } from '../models/index.js'
import { ApiError, send } from '../utils/http.js'

export const audienceControllers = {
  session: async (req, res) => {
    const pitches = await Pitch.find({ event: req.audienceEvent.id })
      .select('startupName mode phase scheduledAt').sort('scheduledAt')
    return send(res, {
      event: { id: req.audienceEvent.id, title: req.audienceEvent.title },
      pitches,
    })
  },
  lobby: async (req, res) => {
    const pitch = await Pitch.findOne({ _id: req.params.pitchId, event: req.audienceEvent.id })
      .select('startupName mode phase scheduledAt phaseStartedAt deadlineAt panel.name')
    if (!pitch) throw new ApiError(404, 'PITCH_NOT_FOUND', 'Pitch not found.')
    return send(res, pitch)
  },
}

