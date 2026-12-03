import mongoose from 'mongoose'
import PDFDocument from 'pdfkit'
import { Scorecard, Startup } from '../models/index.js'
import { findPitch } from './arena.js'
import { calculateTerms, normalizedTerms } from './finance.js'
import { ApiError } from '../utils/http.js'

const dimensions = ['team', 'market', 'traction', 'unitEconomics', 'valuation']

function averageScores(perShark) {
  const valid = perShark.filter((item) => item.scores)
  if (!valid.length) return 0
  const total = valid.reduce((sum, item) => {
    const dimAvg = dimensions.reduce((acc, key) => acc + (item.scores[key] ?? 0), 0) / dimensions.length
    return sum + dimAvg * 10
  }, 0)
  return Math.round(total / valid.length)
}

export async function generateScorecard(user, pitchId) {
  const pitch = await findPitch(user, pitchId)
  if (!['DEAL', 'NO_DEAL', 'CLOSED'].includes(pitch.phase)) {
    throw new ApiError(409, 'SCORECARD_LOCKED', 'Scorecard and private evaluations unlock after the pitch outcome.')
  }
  const startup = await Startup.findById(pitch.startup).lean()
  const evalRows = await mongoose.connection.db.collection('arena_ai_evaluations')
    .find({ pitchId: pitch.id }).sort({ turn: -1 }).toArray()

  const latestByShark = new Map()
  for (const row of evalRows) {
    if (!latestByShark.has(row.sharkId) && row.value) latestByShark.set(row.sharkId, row.value)
  }

  const perShark = pitch.panel.map((entry) => {
    const id = String(entry.shark)
    const ev = latestByShark.get(id) ?? null
    return {
      sharkId: id,
      name: entry.name,
      scores: ev ? {
        team: ev.team, market: ev.market, traction: ev.traction,
        unitEconomics: ev.unitEconomics, valuation: ev.valuation,
      } : null,
      strengths: ev?.strengths ?? [],
      concerns: ev?.concerns ?? [],
      reasoning: ev?.reasoning ?? 'No detailed private evaluation recorded for this pitch.',
    }
  })

  const accepted = pitch.finalOutcome?.offer ? pitch.offers.id(pitch.finalOutcome.offer) : null
  const dealMath = accepted
    ? {
        offerId: accepted.id,
        amount: accepted.amount,
        equity: accepted.equity,
        instrument: accepted.terms?.instrument ?? 'EQUITY',
        ...calculateTerms(normalizedTerms(accepted), startup?.monthlyRevenue ?? null),
      }
    : null

  const summary = pitch.aiFeedback?.summary || (
    pitch.finalOutcome?.type === 'DEAL'
      ? 'Deal closed on stage. Review each investor score and unit-economics feedback below.'
      : 'No deal closed. Use each shark’s concerns and valuation feedback to tighten your next pitch.'
  )
  const strengths = pitch.aiFeedback?.strengths ?? []
  const improvements = (pitch.aiFeedback?.improvements?.length
    ? pitch.aiFeedback.improvements
    : perShark.flatMap((s) => s.concerns)).slice(0, 3)

  const overall = averageScores(perShark) || (pitch.finalOutcome?.type === 'DEAL' ? 78 : 58)
  await Scorecard.findOneAndUpdate(
    { pitch: pitch.id },
    { $set: { overall, feedback: summary, perShark, improvements, strengths, dealMath } },
    { upsert: true, returnDocument: 'after' },
  )

  return {
    pitchId: pitch.id,
    startupName: pitch.startupName ?? startup?.name ?? 'Startup pitch',
    sector: startup?.sector ?? null,
    currency: pitch.offerCurrency || startup?.currency || 'INR',
    mode: pitch.mode,
    phase: pitch.phase,
    outcome: pitch.finalOutcome,
    overall,
    summary,
    strengths,
    improvements,
    dealMath,
    perShark,
    offers: pitch.offers,
    history: pitch.negotiationHistory,
    tokenUsage: pitch.tokenUsage,
  }
}

export function pipeScorecardPdf(scorecard, res) {
  const doc = new PDFDocument({ margin: 48, size: 'A4' })
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="scorecard-${scorecard.pitchId}.pdf"`)
  doc.pipe(res)

  doc.fontSize(20).text('Shark Tank Arena — Pitch Scorecard')
  doc.moveDown(0.3)
  doc.fontSize(12).text(`Startup: ${scorecard.startupName} | Mode: ${scorecard.mode} | Outcome: ${scorecard.outcome?.type ?? scorecard.phase}`)
  doc.text(`Overall Score: ${scorecard.overall} / 100`)
  doc.moveDown()

  doc.fontSize(14).text('Panel Summary')
  doc.fontSize(11).text(scorecard.summary)
  doc.moveDown()

  if (scorecard.dealMath) {
    doc.fontSize(14).text('Deal Valuation & Terms')
    doc.fontSize(11).text(
      `Instrument: ${scorecard.dealMath.instrument} | Amount: ${scorecard.dealMath.amount} ${scorecard.currency} | Equity: ${scorecard.dealMath.equity}%` +
      (scorecard.dealMath.postMoney ? ` | Post-Money: ${scorecard.dealMath.postMoney} ${scorecard.currency}` : '') +
      (scorecard.dealMath.revenueMultiple ? ` | Revenue Multiple: ${scorecard.dealMath.revenueMultiple}x` : ''),
    )
    doc.moveDown()
  }

  if (scorecard.improvements.length) {
    doc.fontSize(14).text('Top Improvement Areas')
    for (const item of scorecard.improvements) doc.fontSize(11).text(`• ${item}`)
    doc.moveDown()
  }

  doc.fontSize(14).text('Per-Shark Evaluation Breakdown')
  doc.moveDown(0.4)
  for (const shark of scorecard.perShark) {
    doc.fontSize(12).text(shark.name)
    if (shark.scores) {
      doc.fontSize(10).text(
        `Team ${shark.scores.team}/10 | Market ${shark.scores.market}/10 | Traction ${shark.scores.traction}/10 | Unit Econ ${shark.scores.unitEconomics}/10 | Valuation ${shark.scores.valuation}/10`,
      )
    }
    doc.fontSize(10).text(`Feedback: ${shark.reasoning}`)
    if (shark.concerns.length) doc.text(`Concerns: ${shark.concerns.join('; ')}`)
    doc.moveDown(0.6)
  }

  doc.moveDown().fontSize(9).text('Educational simulation. Not investment advice. Sharks are fictional AI characters.')
  doc.end()
}
