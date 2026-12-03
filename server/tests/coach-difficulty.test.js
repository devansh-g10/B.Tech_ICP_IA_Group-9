import mongoose from 'mongoose'
import { describe, expect, it } from 'vitest'
import { computeHeuristicCounter } from '../src/services/coach.js'
import { practicePitch } from '../src/validators/arena.js'

const oid = () => new mongoose.Types.ObjectId().toString()

describe('practice difficulty validation', () => {
  it('defaults difficulty to standard and validates allowed levels', () => {
    const panel = Array.from({ length: 5 }, () => ({ shark: oid(), initialBudget: 100000 }))
    const base = { startup: oid(), panel }
    expect(practicePitch.parse(base).difficulty).toBe('standard')
    expect(practicePitch.parse({ ...base, difficulty: 'brutal' }).difficulty).toBe('brutal')
    expect(practicePitch.safeParse({ ...base, difficulty: 'impossible' }).success).toBe(false)
  })
})

describe('AI counter-offer coach heuristic', () => {
  it('suggests a bounded equity counter maintaining >51% founder ownership', () => {
    const offer = {
      _id: oid(),
      amount: 5000000,
      equity: 12,
      terms: {
        instrument: 'EQUITY', amount: 5000000, equity: 12,
        annualInterest: 0, termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [],
      },
    }
    const result = computeHeuristicCounter(offer, { monthlyRevenue: 420000, equityOffered: 5 })
    expect(result.suggestedAmount).toBe(5000000)
    expect(result.suggestedEquity).toBeGreaterThan(0)
    expect(result.suggestedEquity).toBeLessThanOrEqual(49)
    expect(result.targetPostMoney).toBeGreaterThan(result.currentPostMoney)
    expect(result.talkingPoints.length).toBeGreaterThanOrEqual(2)
  })
})
