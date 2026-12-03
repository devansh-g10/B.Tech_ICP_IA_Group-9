import { offer as offerSchema } from '../schemas/investor.js'

export function validTerms(terms) {
  const parsed = offerSchema.safeParse(terms)
  if (!parsed.success) return false
  const data = parsed.data
  if (data.instrument === 'EQUITY' && data.equity <= 0) return false
  if (data.instrument === 'DEBT' && data.termMonths <= 0) return false
  if (data.instrument === 'ROYALTY' && (data.royaltyRate <= 0 || data.royaltyCap <= 0)) return false
  return true
}

export function offerFitsPanel(offer, panel = []) {
  if (!offer || !Number.isFinite(offer.amount) || offer.amount <= 0) return false
  if (!Number.isFinite(offer.equity) || offer.equity < 0 || offer.equity > 100) return false

  const budgets = new Map(panel.map((entry) => [String(entry.shark ?? entry.sharkId), entry.remainingBudget]))
  const partners = offer.terms?.partners
  if (Array.isArray(partners) && partners.length > 0) {
    const seen = new Set()
    let total = 0
    for (const partner of partners) {
      const id = String(partner?.sharkId ?? '')
      const contribution = Number(partner?.contribution ?? partner?.amount)
      if (!id || seen.has(id) || !Number.isFinite(contribution) || contribution <= 0) return false
      const available = budgets.get(id)
      if (!Number.isFinite(available) || available < contribution) return false
      seen.add(id)
      total += contribution
    }
    return total === offer.amount
  }

  const available = budgets.get(String(offer.shark ?? ''))
  return Number.isFinite(available) && available >= offer.amount
}

export function validateProposals(decisions = [], panel = []) {
  const entries = Array.isArray(decisions)
    ? decisions
    : Object.entries(decisions ?? {}).map(([sharkId, value]) => ({ sharkId, ...value }))
  const normalizedPanel = panel.map((entry) => ({
    shark: String(entry.shark ?? entry.sharkId ?? ''),
    remainingBudget: entry.remainingBudget,
  }))
  const offers = []
  for (const decision of entries) {
    if (!decision || decision.decision === 'OUT' || decision.action === 'OUT') continue
    const terms = decision.offer ?? decision.terms
    const amount = Number(terms?.amount ?? decision.amount)
    const equity = Number(terms?.equity ?? decision.equity ?? decision.equityPct)
    const candidate = {
      shark: decision.shark ?? decision.sharkId,
      amount,
      equity,
      terms,
      status: 'offered',
    }
    if (offerFitsPanel(candidate, normalizedPanel)) offers.push(candidate)
  }
  return offers
}
