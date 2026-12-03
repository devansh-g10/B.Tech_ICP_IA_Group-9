import mongoose from 'mongoose'
import { z } from 'zod'
import { createInvestorAgent } from '../ai/agents/investor.js'
import { createGemini } from '../ai/gemini.js'
import { demoInvestor } from '../ai/demoInvestor.js'
import { findPersona } from '../ai/personas/panel.js'
import { createTrace } from '../ai/trace.js'
import { Event, Pitch, Shark } from '../models/index.js'
import { ApiError, send } from '../utils/http.js'

const sharkUpdate = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  specialty: z.string().trim().min(1).max(80).optional(),
  thesis: z.string().trim().min(1).max(600).optional(),
  personality: z.string().trim().max(300).optional(),
  tone: z.string().trim().max(300).optional(),
  catchphrase: z.string().trim().max(300).optional(),
  systemPrompt: z.string().trim().max(2000).optional(),
  riskAppetite: z.number().int().min(1).max(5).optional(),
  valuationDiscipline: z.number().int().min(1).max(5).optional(),
  maxSingleDeal: z.number().min(0).max(1e12).optional(),
  defaultBudget: z.number().min(0).max(1e12).optional(),
  voiceId: z.string().trim().max(80).optional(),
})

const testPrompt = z.strictObject({
  pitchText: z.string().trim().min(3).max(2000),
})

export function adminControllers(env) {
  return {
    sharks: async (req, res) => {
      const docs = await Shark.find().sort('name').lean()
      const merged = docs.map((doc) => ({ ...findPersona(doc.slug), ...doc }))
      return send(res, merged)
    },
    updateShark: async (req, res) => {
      const parsed = sharkUpdate.safeParse(req.body)
      if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', parsed.error.issues[0].message)
      const updated = await Shark.findByIdAndUpdate(
        req.params.sharkId,
        { $set: parsed.data },
        { returnDocument: 'after', runValidators: true },
      ).lean()
      if (!updated) throw new ApiError(404, 'SHARK_NOT_FOUND', 'Shark persona not found.')
      return send(res, { ...findPersona(updated.slug), ...updated })
    },
    testShark: async (req, res) => {
      const parsed = testPrompt.safeParse(req.body)
      if (!parsed.success) throw new ApiError(400, 'VALIDATION_ERROR', parsed.error.issues[0].message)
      const doc = await Shark.findById(req.params.sharkId).lean()
      if (!doc) throw new ApiError(404, 'SHARK_NOT_FOUND', 'Shark persona not found.')
      const persona = { ...findPersona(doc.slug), ...doc }
      const generate = env.GEMINI_API_KEY ? createGemini(env) : demoInvestor
      const agent = createInvestorAgent({ generate, trace: createTrace(env) })
      const reply = await agent('question', {
        pitchId: 'sandbox',
        startup: { name: 'Sandbox Startup', sector: 'General' },
        founderPitch: parsed.data.pitchText,
        turns: [],
      }, { sharkId: String(doc._id), name: persona.name, remainingBudget: persona.defaultBudget ?? 20000000, persona })
      return send(res, {
        shark: persona.name,
        mode: env.GEMINI_API_KEY ? 'gemini' : 'demo',
        reply: reply ?? { action: 'ASK_QUESTION', text: persona.questions?.[0] ?? 'Explain your unit economics.' },
      })
    },
    costs: async (req, res) => {
      const usageDocs = await mongoose.connection.db.collection('arena_ai_usage').find().toArray()
      const pitches = await Pitch.find().select('startupName mode phase tokenUsage createdAt').sort('-createdAt').limit(30).lean()
      const events = await Event.find().select('title code status').lean()
      const pitchUsage = usageDocs.filter((row) => String(row._id).startsWith('pitch:'))
      const totals = pitchUsage.reduce((acc, row) => ({
        input: acc.input + (row.input ?? 0),
        output: acc.output + (row.output ?? 0),
        reserved: acc.reserved + Math.max(0, row.reserved ?? 0),
      }), { input: 0, output: 0, reserved: 0 })
      const estimatedCostInr = Number((((totals.input * 0.15 + totals.output * 0.6) / 1e6) * 85).toFixed(4))
      return send(res, {
        totals: { ...totals, estimatedCostInr },
        pitches: pitches.map((p) => {
          const row = usageDocs.find((item) => item._id === 'pitch:' + String(p._id))
          return {
            id: String(p._id),
            startupName: p.startupName ?? 'Startup pitch',
            mode: p.mode,
            phase: p.phase,
            input: row?.input ?? p.tokenUsage?.input ?? 0,
            output: row?.output ?? p.tokenUsage?.output ?? 0,
            createdAt: p.createdAt,
          }
        }),
        eventCount: events.length,
      })
    },
  }
}
