import { z } from 'zod'
import { pauseStage } from '../services/stage.js'
import { findPitch } from '../services/arena.js'
import { ApiError, send } from '../utils/http.js'

const text = z.string().trim().min(1).max(6000)
const questionId = z.string().regex(/^\d{1,2}$/)
export const startAi = z.strictObject({ founderPitch: text })
export const submitAi = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('answer'), questionId, text }),
  z.strictObject({ action: z.enum(['skip', 'finish']), questionId }),
])
export const pauseAi = z.strictObject({ paused: z.boolean() })

export function aiControllers(engine) {
  return {
    session: async (req, res) => send(res, await engine.session(await findPitch(req.user, req.params.pitchId))),
    start: async (req, res) => send(res, await engine.start(
      await findPitch(req.user, req.params.pitchId), req.validated.founderPitch,
    )),
    submit: async (req, res) => {
      const pitch = await findPitch(req.user, req.params.pitchId)
      const { action } = req.validated
      if (action === 'answer' ? req.user.role !== 'founder' : pitch.mode !== 'practice' && req.user.role !== 'host') {
        throw new ApiError(403, 'AI_ACTION_FORBIDDEN', 'Your role cannot perform this Q&A action.')
      }
      return send(res, await engine.submit(pitch, req.validated))
    },
    pause: async (req, res) => {
      const pitch = await findPitch(req.user, req.params.pitchId)
      if (pitch.mode === 'live' && req.user.role !== 'host') {
        throw new ApiError(403, 'AI_ACTION_FORBIDDEN', 'Only the live-event host can pause a pitch.')
      }
      return send(res, await engine.session(await pauseStage(pitch, req.validated.paused)))
    },
    recover: async (req, res) => send(res, await engine.recover(await findPitch(req.user, req.params.pitchId))),
  }
}

