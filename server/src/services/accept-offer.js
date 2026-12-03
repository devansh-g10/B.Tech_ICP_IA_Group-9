import { ApiError } from '../utils/http.js'

function fundingShares(offer) {
  const investors = offer.sharkIds
  if (!Number.isSafeInteger(offer.amount) || offer.amount <= 0 || !Array.isArray(investors) ||
      !investors.length || new Set(investors).size !== investors.length ||
      investors.some((key) => typeof key !== 'string' || !key)) {
    throw new ApiError(409, 'INVALID_OFFER', 'Offer funding is invalid.')
  }
  if (investors.length === 1) return [{ sharkKey: investors[0], amount: offer.amount }]
  const shares = offer.shares
  if (!Array.isArray(shares) || shares.length !== investors.length ||
      new Set(shares.map((share) => share?.sharkKey)).size !== investors.length ||
      shares.some((share) => !investors.includes(share?.sharkKey) ||
        !Number.isSafeInteger(share.amount) || share.amount <= 0) ||
      shares.reduce((total, share) => total + share.amount, 0) !== offer.amount) {
    throw new ApiError(409, 'INVALID_OFFER', 'Joint funding must account for the full offer.')
  }
  return shares
}

// The caller runs the whole operation inside a retryable MongoDB transaction.
export async function acceptOffer(db, session, { pitchId, offerId, founderId }) {
  const pitches = db.collection('pitches')
  const pitch = await pitches.findOne({ _id: pitchId }, { session })
  if (!pitch) throw new ApiError(404, 'PITCH_NOT_FOUND', 'Pitch not found.')
  const startup = await db.collection('startups').findOne(
    { _id: pitch.startupId, ownerId: founderId }, { session, projection: { _id: 1 } },
  )
  if (!startup) throw new ApiError(403, 'FORBIDDEN', 'Only the startup owner can accept an offer.')
  if (pitch.outcome?.status === 'DEAL' && offerId.equals(pitch.outcome.offerId)) return pitch.outcome
  if (pitch.phase !== 'NEGOTIATION') throw new ApiError(409, 'WRONG_PHASE', 'Negotiation is not open.')
  if (pitch.endsAt != null && pitch.endsAt <= new Date()) {
    throw new ApiError(409, 'NEGOTIATION_CLOSED', 'Offer acceptance window has closed.')
  }
  const offer = pitch.offers?.find((item) => offerId.equals(item._id))
  if (!offer) throw new ApiError(404, 'OFFER_NOT_FOUND', 'Offer not found.')
  if (offer.status !== 'ACTIVE') throw new ApiError(409, 'OFFER_NOT_ACTIVE', 'Offer is no longer active.')

  const practice = pitch.mode === 'PRACTICE' && !pitch.eventId
  const budgets = practice ? pitches : db.collection('events')
  for (const { sharkKey, amount } of fundingShares(offer)) {
    const debit = await budgets.updateOne({
      _id: practice ? pitchId : pitch.eventId,
      panel: { $elemMatch: { sharkKey, budgetLeft: { $gte: amount } } },
    }, { $inc: { 'panel.$.budgetLeft': -amount } }, { session })
    if (!debit.modifiedCount) throw new ApiError(409, 'INSUFFICIENT_BUDGET', 'Shark funding is unavailable.')
  }

  const acceptedAt = new Date()
  const outcome = { status: 'DEAL', offerId, acceptedAt, valuation: null }
  if (offer.equityPct > 0) outcome.valuation = offer.amount / (offer.equityPct / 100)
  const result = await pitches.updateOne({
    _id: pitchId, phase: 'NEGOTIATION',
    $or: [{ endsAt: null }, { endsAt: { $gt: acceptedAt } }],
    offers: { $elemMatch: { _id: offerId, status: 'ACTIVE' } },
  }, {
    $set: { phase: 'DEAL', outcome, 'offers.$.status': 'ACCEPTED' },
  }, { session })
  if (!result.modifiedCount) throw new ApiError(409, 'NEGOTIATION_CLOSED', 'Offer acceptance window has closed.')
  return outcome
}
