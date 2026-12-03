const MAX_PER_SHARK = 3

export function qnaFinished(state) {
  const limit = state.questionLimit ?? 10
  if (state.finish || (state.turns?.length ?? 0) >= limit) return true
  const counts = new Map()
  for (const turn of state.turns ?? []) counts.set(turn.sharkId, (counts.get(turn.sharkId) ?? 0) + 1)
  return state.panel?.length > 0 && state.panel.every((entry) => (counts.get(entry.sharkId) ?? 0) >= MAX_PER_SHARK)
}

export function questionIsNew(text, turns = []) {
  if (typeof text !== 'string' || !text.trim()) return false
  const normalized = text.trim().toLowerCase()
  return !turns.some((item) => item?.text?.trim().toLowerCase() === normalized)
}

export function questionIsRelevant(text, state) {
  if (typeof text !== 'string') return false
  const trimmed = text.trim()
  if (trimmed.length < 8) return false
  // Ensure question stays focused on business/startup rather than generic chatter.
  const startupName = state?.startup?.name?.toLowerCase()
  if (startupName && trimmed.toLowerCase().includes(startupName)) return true
  return trimmed.includes('?') || /\b(revenue|margin|customer|user|cac|ltv|growth|market|moat|cost|unit|price|scale|equity|profit|delivery|churn)\b/i.test(trimmed)
}

export function selectInvestor(state) {
  const panel = state.panel ?? []
  if (!panel.length) return null
  const turns = state.turns ?? []
  const lastText = [turns.at(-1)?.answer, state.startup?.sector, state.startup?.industry, state.founderPitch]
    .filter(Boolean).join(' ').toLowerCase()

  const counts = new Map()
  for (const turn of turns) counts.set(turn.sharkId, (counts.get(turn.sharkId) ?? 0) + 1)
  const lastSpeaker = turns.at(-1)?.sharkId
  const secondLastSpeaker = turns.at(-2)?.sharkId

  let best = panel[0]
  let bestScore = -Infinity
  for (const investor of panel) {
    const asked = counts.get(investor.sharkId) ?? 0
    if (asked >= MAX_PER_SHARK) continue
    let score = 0
    const sectors = investor.persona?.sectors ?? []
    for (const sector of sectors) {
      if (lastText.includes(sector.toLowerCase())) score += 3
    }
    const concerns = state.evaluations?.[investor.sharkId]?.concerns ?? []
    if (concerns.length) score += 2
    // Fairness: boost investors who haven't spoken yet and penalize immediate repeats.
    if (asked === 0) score += 4
    else score -= asked * 2
    if (investor.sharkId === lastSpeaker) score -= 10
    if (investor.sharkId === secondLastSpeaker) score -= 3
    if (score > bestScore) {
      bestScore = score
      best = investor
    }
  }
  return best
}
