import mongoose from 'mongoose'
export { Startup, Event, Pitch } from './arena.js'

const { Schema, model } = mongoose
export const roles = ['founder', 'host', 'audience', 'admin']
const text = (maxlength) => ({ type: String, required: true, trim: true, maxlength })
const nullableText = (maxlength) => ({ type: String, trim: true, maxlength, default: '' })
const ref = (modelName) => ({ type: Schema.Types.ObjectId, ref: modelName, required: true, index: true })
const status = (values) => ({ type: String, enum: values, default: values[0], required: true })
const makeModel = (name, fields) => model(name, new Schema(fields, { timestamps: true }))

export const User = makeModel('User', {
  name: text(80),
  email: { ...text(254), lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: roles, required: true },
})
export const Session = makeModel('Session', {
  user: ref('User'),
  expiresAt: { type: Date, required: true, expires: 0 },
})
export const Shark = makeModel('Shark', {
  slug: { ...text(80), unique: true },
  name: text(80),
  specialty: text(80),
  thesis: text(600),
  personality: nullableText(300),
  tone: nullableText(300),
  catchphrase: nullableText(300),
  systemPrompt: nullableText(2000),
  sectors: { type: [String], default: [] },
  riskAppetite: { type: Number, min: 1, max: 5, default: 3 },
  valuationDiscipline: { type: Number, min: 1, max: 5, default: 3 },
  maxSingleDeal: { type: Number, min: 0, default: 15000000 },
  defaultBudget: { type: Number, min: 0, default: 20000000 },
  voiceId: nullableText(80),
})
export const Poll = makeModel('Poll', {
  pitch: { ...ref('Pitch'), required: false },
  votes: { type: [{ _id: false, voter: String, choice: Number }], select: false, default: [] },
  event: ref('Event'), question: text(240), options: {
    type: [text(120)], validate: (options) => options.length >= 2 && options.length <= 8,
  }, status: status(['draft', 'open', 'closed']),
})
export const Scorecard = makeModel('Scorecard', {
  pitch: { ...ref('Pitch'), unique: true },
  overall: { type: Number, required: true, min: 0, max: 100 },
  feedback: text(4000),
  perShark: { type: [Schema.Types.Mixed], default: [] },
  improvements: { type: [String], default: [] },
  strengths: { type: [String], default: [] },
  dealMath: { type: Schema.Types.Mixed, default: null },
})

export const StageMessage = makeModel('StageMessage', {
  _id: String, pitch: ref('Pitch'), speaker: text(80), text: text(10000), sequence: Number,
})
