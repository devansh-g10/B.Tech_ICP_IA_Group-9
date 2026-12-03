import { generateScorecard, pipeScorecardPdf } from '../services/scorecard.js'
import { send } from '../utils/http.js'

export const scorecardControllers = {
  detail: async (req, res) => send(res, await generateScorecard(req.user, req.params.pitchId)),
  pdf: async (req, res) => pipeScorecardPdf(await generateScorecard(req.user, req.params.pitchId), res),
}
