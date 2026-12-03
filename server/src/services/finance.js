import { validTerms } from '../ai/agents/offers.js'
import { ApiError } from '../utils/http.js'

const invalid = (message) => new ApiError(422, 'INVALID_OFFER', message)

export function units(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1e12 || Number(value.toFixed(2)) !== value) {
    throw invalid('Enter a non-negative amount or percentage with at most two decimal places.')
  }
  return BigInt(value.toFixed(2).replace('.', ''))
}

export const display = (value) => Number(value) / 100
const divide = (numerator, denominator) => (numerator + denominator / 2n) / denominator

export function calculateTerms(terms, monthlyRevenue, currentOwnership = 100) {
  const amount = units(terms.amount)
  const equity = units(terms.equity)
  const ownership = units(currentOwnership)
  const annual = monthlyRevenue == null ? null : units(monthlyRevenue) * 12n
  const post = equity ? divide(amount * 10000n, equity) : null
  const loan = terms.termMonths
    ? divide(amount * units(terms.annualInterest) * BigInt(terms.termMonths), 120000n)
    : null
  return {
    postMoney: post === null ? null : display(post),
    preMoney: post === null ? null : display(post - amount),
    annualRevenue: annual === null ? null : display(annual),
    revenueMultiple: post !== null && annual ? display(divide(post * 100n, annual)) : null,
    founderOwnership: display(divide(ownership * (10000n - equity), 10000n)),
    debtRepayment: loan === null ? null : display(amount + loan),
    debtInterest: loan === null ? null : display(loan),
    royaltyCap: terms.royaltyRate ? terms.royaltyCap : null,
    monthlyRoyalty: terms.royaltyRate && monthlyRevenue != null
      ? display([divide(units(monthlyRevenue) * units(terms.royaltyRate), 10000n), units(terms.royaltyCap)].reduce((a, b) => a < b ? a : b))
      : null,
  }
}

export function normalizedTerms(offer) {
  return offer.terms ?? {
    instrument: 'EQUITY', amount: offer.amount, equity: offer.equity, annualInterest: 0,
    termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [],
  }
}

export function planInvestment({ terms, sharkId, panel, startup = {}, minimumOwnership = 51 }) {
  if (!validTerms(terms)) throw invalid('The proposed financing terms are invalid.')
  const amount = units(terms.amount)
  if (amount === 0n) throw invalid('The investment must be positive.')
  const rows = terms.partners.length ? terms.partners : [{ sharkId, contribution: terms.amount }]
  if (!rows.some((row) => row.sharkId === sharkId) ||
      rows.reduce((sum, row) => sum + units(row.contribution), 0n) !== amount) {
    throw invalid('Joint commitments must include the lead investor and exactly match the investment.')
  }
  const remaining = new Map()
  for (const row of rows) {
    const shark = panel.find((entry) => String(entry.shark) === row.sharkId)
    if (!shark || units(row.contribution) > units(shark.remainingBudget)) {
      throw new ApiError(409, 'INSUFFICIENT_BUDGET', 'An investor no longer has enough budget for this offer.')
    }
    remaining.set(row.sharkId, display(units(shark.remainingBudget) - units(row.contribution)))
  }

  const calculations = calculateTerms(terms, startup.monthlyRevenue)
  if (units(terms.equity) > 10000n - units(minimumOwnership)) throw invalid('The founder would fall below the minimum ownership.')
  if ((calculations.revenueMultiple ?? 0) > 100 || (calculations.postMoney ?? 0) > 1e12) {
    throw invalid('The implied valuation exceeds the arena valuation limits.')
  }
  if (terms.annualInterest > 40 || terms.royaltyRate > 30 ||
      (terms.royaltyRate > 0 && units(terms.royaltyCap) > amount * 10n)) {
    throw invalid('The proposed interest, royalty rate, or recovery cap exceeds arena limits.')
  }
  return { calculations, remaining }
}
