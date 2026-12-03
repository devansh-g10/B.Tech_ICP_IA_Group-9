import mongoose from 'mongoose'
import jwt from 'jsonwebtoken'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { acceptOffer } from '../src/services/accept-offer.js'
import { requireFounder } from '../src/middlewares/founder.js'

const oid = () => new mongoose.Types.ObjectId()
const ids = { pitchId: oid(), offerId: oid(), founderId: oid() }
const session = {}
const pitches = { findOne: vi.fn(), updateOne: vi.fn() }
const startups = { findOne: vi.fn() }
const events = { updateOne: vi.fn() }
const collections = { pitches, startups, events }
const db = { collection: (name) => collections[name] }
const accept = () => acceptOffer(db, session, ids)

describe('founder offer acceptance', () => {
  let pitch, offer
  beforeEach(() => {
    vi.resetAllMocks()
    offer = { _id: ids.offerId, amount: 5000000, equityPct: 10, status: 'ACTIVE', sharkIds: ['meher'] }
    pitch = { phase: 'NEGOTIATION', startupId: oid(), eventId: oid(), offers: [offer] }
    pitches.findOne.mockResolvedValue(pitch)
    startups.findOne.mockResolvedValue({ _id: pitch.startupId })
    events.updateOne.mockResolvedValue({ modifiedCount: 1 })
    pitches.updateOne.mockResolvedValue({ modifiedCount: 1 })
  })

  it('debits the event budget and closes the pitch in the same session', async () => {
    const result = await accept()
    expect(result).toMatchObject({ status: 'DEAL', offerId: ids.offerId, valuation: 50000000 })
    expect(startups.findOne).toHaveBeenCalledWith({ _id: pitch.startupId, ownerId: ids.founderId },
      expect.objectContaining({ session }))
    expect(events.updateOne).toHaveBeenCalledWith({
      _id: pitch.eventId, panel: { $elemMatch: { sharkKey: 'meher', budgetLeft: { $gte: 5000000 } } },
    }, { $inc: { 'panel.$.budgetLeft': -5000000 } }, { session })
    expect(pitches.updateOne).toHaveBeenCalledWith(expect.objectContaining({ phase: 'NEGOTIATION' }),
      { $set: { phase: 'DEAL', outcome: result, 'offers.$.status': 'ACCEPTED' } }, { session })
  })

  it('returns the previous result on retry without debiting again', async () => {
    pitch.phase = 'CLOSED'
    pitch.outcome = { status: 'DEAL', offerId: ids.offerId }
    await expect(accept()).resolves.toEqual(pitch.outcome)
    expect(events.updateOne).not.toHaveBeenCalled()
  })

  it.each([
    ['withdrawn offer', () => { offer.status = 'WITHDRAWN' }, 'OFFER_NOT_ACTIVE'],
    ['expired negotiation', () => { pitch.endsAt = new Date(0) }, 'NEGOTIATION_CLOSED'],
    ['wrong phase', () => { pitch.phase = 'QNA' }, 'WRONG_PHASE'],
    ['wrong founder', () => startups.findOne.mockResolvedValue(null), 'FORBIDDEN'],
  ])('rejects %s before touching budgets', async (_, setup, code) => {
    setup()
    await expect(accept()).rejects.toMatchObject({ code })
    expect(events.updateOne).not.toHaveBeenCalled()
  })

  it('aborts the transaction if either joint investor lacks funds', async () => {
    offer.sharkIds.push('tara')
    offer.shares = offer.sharkIds.map((sharkKey) => ({ sharkKey, amount: offer.amount / 2 }))
    events.updateOne.mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 0 })
    await expect(accept()).rejects.toMatchObject({ code: 'INSUFFICIENT_BUDGET' })
    expect(pitches.updateOne).not.toHaveBeenCalled()
  })
})

describe('founder authentication', () => {
  const secret = 'unit-test-only-secret'.repeat(2)
  function authenticate(token) {
    const req = { get: () => 'Bearer ' + token }
    requireFounder(secret)(req, {}, vi.fn())
    return req.founderId
  }
  const sign = (role) => jwt.sign({ role }, secret, { subject: ids.founderId.toHexString(), expiresIn: 60 })
  it('accepts the signed founder identity', () => expect(authenticate(sign('FOUNDER'))).toEqual(ids.founderId))
  it('rejects a host', () => expect(() => authenticate(sign('HOST'))).toThrow(/Only founders/))
  it('rejects an invalid token', () => expect(() => authenticate('invalid')).toThrow(/valid founder access token/))
})
