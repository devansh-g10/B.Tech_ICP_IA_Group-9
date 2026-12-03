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
      if (!id || seen.has(id) || !Number.isFinite(partner?.amount) || partner.amount <= 0) return false
      const available = budgets.get(id)
      if (!Number.isFinite(available) || available < partner.amount) return false
      seen.add(id)
      total += partner.amount
    }
    return total === offer.amount
  }

  const available = budgets.get(String(offer.shark ?? ''))
  return Number.isFinite(available) && available >= offer.amount
}

export function validateProposals(decisions = [], panel = []) {
  if (!Array.isArray(decisions)) return []
  const normalizedPanel = panel.map((entry) => ({
    shark: String(entry.shark ?? entry.sharkId ?? ''),
    remainingBudget: entry.remainingBudget,
  }))
  const offers = []
  for (const decision of decisions) {
    if (!decision || decision.decision === 'OUT') continue
    const candidate = {
      shark: decision.shark ?? decision.sharkId,
      amount: Number(decision.amount),
      equity: Number(decision.equity ?? decision.equityPct),
      terms: decision.terms,
      status: 'offered',
    }
    if (offerFitsPanel(candidate, normalizedPanel)) offers.push(candidate)
  }
  return offers
}
