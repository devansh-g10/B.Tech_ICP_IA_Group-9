import { z } from 'zod'

export const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid record ID.')
const money = z.number().finite().min(0).max(1e12)
const percentage = z.number().min(0).max(100)
const boundedText = (max) => z.string().trim().min(1).max(max)
const nullableFields = {
  summary: boundedText(2000),
  industry: boundedText(100),
  sector: boundedText(100),
  stage: boundedText(80),
  monthlyRevenue: money,
  grossMargin: z.number().min(-100000).max(100),
  customers: z.number().int().min(0).max(1e12),
  growthMetrics: boundedText(1000),
  businessModel: boundedText(600),
  fundingAsk: money,
  equityOffered: percentage,
  currency: z.string().regex(/^[A-Z]{3}$/),
}
const nullable = Object.fromEntries(
  Object.entries(nullableFields).map(([name, schema]) => [name, schema.nullable()]),
)

export const businessExtraction = z.strictObject({ name: boundedText(100).nullable(), ...nullable })
export const startupProfile = z.strictObject({
  name: boundedText(100),
  ...Object.fromEntries(Object.entries(nullable).map(([key, field]) => [key, field.optional()])),
})
export const confirmStartup = z.strictObject({ revision: z.number().int().nonnegative() })
export const panelEntry = z.strictObject({ shark: id, initialBudget: money })
export const panel = z.array(panelEntry).length(5).refine(
  (entries) => new Set(entries.map(({ shark }) => shark.toLowerCase())).size === 5,
  'Select five different sharks.',
)
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value))
export const eventDetails = z.strictObject({
  title: boundedText(120), description: boundedText(2000), startsAt: date, panel,
})
export const eventStatus = z.strictObject({ status: z.enum(['live', 'ended']) })
export const schedulePitch = z.strictObject({ startup: id, scheduledAt: date })
export const reschedulePitch = z.strictObject({ scheduledAt: date })
export const difficulties = ['friendly', 'standard', 'brutal']
export const practicePitch = z.strictObject({ startup: id, panel, difficulty: z.enum(difficulties).default('standard') })
export const phases = ['LOBBY', 'PITCH', 'QNA', 'OFFERS', 'NEGOTIATION', 'DEAL', 'NO_DEAL', 'CLOSED']
export const transitionPitch = z.strictObject({ expectedPhase: z.enum(phases), phase: z.enum(phases) })

