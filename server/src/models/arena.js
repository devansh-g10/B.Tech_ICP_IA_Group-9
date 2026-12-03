import mongoose from 'mongoose'
import { phases } from '../validators/arena.js'

const { Schema, model } = mongoose
const text = (maxlength) => ({ type: String, required: true, trim: true, maxlength })
const ref = (target, required = true) => ({ type: Schema.Types.ObjectId, ref: target, required, index: true })
const nullableText = (maxlength) => ({ type: String, trim: true, maxlength, default: null })
const amount = { type: Number, min: 0, max: 1e12, default: null }
const deckSchema = new Schema({
  asset: text(300),
  filename: text(150),
  uploadedAt: { type: Date, required: true },
}, { _id: false })
const panelSchema = new Schema({
  shark: { type: Schema.Types.ObjectId, ref: 'Shark', required: true },
  name: text(80),
  initialBudget: { ...amount, required: true },
  remainingBudget: { ...amount, required: true },
}, { _id: false })

export const Startup = model('Startup', new Schema({
  founder: ref('User'),
  name: text(100),
  summary: nullableText(2000),
  industry: nullableText(100),
  sector: nullableText(100),
  stage: nullableText(80),
  monthlyRevenue: amount,
  grossMargin: { type: Number, min: -100000, max: 100, default: null },
  customers: { ...amount, validate: (value) => value === null || Number.isInteger(value) },
  growthMetrics: nullableText(1000),
  businessModel: nullableText(600),
  fundingAsk: amount,
  equityOffered: { type: Number, min: 0, max: 100, default: null },
  currency: nullableText(3),
  confirmationStatus: { type: String, enum: ['draft', 'confirmed'], default: 'draft' },
  confirmedAt: { type: Date, default: null },
  revision: { type: Number, default: 0 },
  deck: { type: deckSchema, default: null, select: false },
  extractedInfo: { type: Schema.Types.Mixed, default: null },
  deletedAt: { type: Date, default: null },
}, { timestamps: true }))

export const Event = model('Event', new Schema({
  host: ref('User'),
  code: { ...text(12), uppercase: true, unique: true, match: /^[A-Z0-9]{4,12}$/ },
  title: text(120),
  description: nullableText(2000),
  startsAt: { type: Date, default: null },
  budgetCurrency: nullableText(3),
  demo: { type: Boolean, default: false },
  panel: { type: [panelSchema], default: [] },
  status: { type: String, enum: ['draft', 'live', 'ended'], default: 'draft', required: true },
}, { timestamps: true }))

const transcriptSchema = new Schema({
  speaker: text(80), text: text(10000), details: Schema.Types.Mixed, at: { type: Date, required: true },
}, { _id: false })
const offerSchema = new Schema({
  shark: { type: Schema.Types.ObjectId, ref: 'Shark', required: true },
  amount: { ...amount, required: true },
  equity: { type: Number, min: 0, max: 100, required: true },
  terms: { type: Schema.Types.Mixed, default: undefined },
  calculations: Schema.Types.Mixed,
  version: { type: Number, default: 0 },
  expiresAt: Date,
  status: { type: String, enum: ['offered', 'accepted', 'declined', 'withdrawn'], default: 'offered' },
})
const evaluationSchema = new Schema({
  shark: { type: Schema.Types.ObjectId, ref: 'Shark', required: true },
  score: { type: Number, min: 0, max: 100 },
  feedback: text(4000),
}, { _id: false })
const pitchSchema = new Schema({
  founder: ref('User', false),
  startup: ref('Startup'),
  startupName: nullableText(100),
  offerCurrency: nullableText(3),
  event: ref('Event', false),
  mode: { type: String, enum: ['live', 'practice'], default: 'live' },
  difficulty: { type: String, enum: ['friendly', 'standard', 'brutal'], default: 'standard' },
  panel: { type: [panelSchema], default: [] },
  phase: { type: String, enum: phases, default: 'LOBBY' },
  scheduledAt: { type: Date, default: null },
  phaseStartedAt: { type: Date, default: Date.now },
  deadlineAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  transcript: { type: [transcriptSchema], default: [] },
  evaluations: { type: [evaluationSchema], default: [], select: false },
  aiFeedback: { type: Schema.Types.Mixed, default: null },
  offers: { type: [offerSchema], default: [] },
  offerActions: { type: [Schema.Types.Mixed], default: [], select: false },
  pausedAt: Date,
  pauseReason: String,
  reactionsMuted: { type: Boolean, default: false },
  demo: { type: Boolean, default: false },
  negotiationHistory: { type: [transcriptSchema], default: [] },
  finalOutcome: {
    type: new Schema({
      type: { type: String, enum: ['DEAL', 'NO_DEAL'], required: true },
      offer: Schema.Types.ObjectId,
      at: { type: Date, required: true },
    }, { _id: false }),
    default: null,
  },
  tokenUsage: {
    input: { type: Number, min: 0, default: 0 },
    output: { type: Number, min: 0, default: 0 },
  },
  // Retained for consumers of Phase 1 documents. Phase 2 uses phase.
  status: { type: String, enum: ['queued', 'active', 'completed'], default: 'queued' },
}, { timestamps: true, optimisticConcurrency: true })

pitchSchema.index({ event: 1, scheduledAt: 1 }, {
  unique: true, partialFilterExpression: { event: { $type: 'objectId' }, scheduledAt: { $type: 'date' } },
})
pitchSchema.index({ event: 1, startup: 1 }, {
  unique: true, partialFilterExpression: { event: { $type: 'objectId' }, scheduledAt: { $type: 'date' } },
})
export const Pitch = model('Pitch', pitchSchema)

