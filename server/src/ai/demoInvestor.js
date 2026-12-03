const offer = (amount, equity) => ({
  instrument: 'EQUITY', amount, equity, annualInterest: 0,
  termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [],
})
const questions = {
  Kabir: 'How do you keep tiffin delivery reliable across three cities?',
  Meher: 'How many hostel students reorder after their first month?',
  Naina: 'What is your most efficient channel for acquiring students?',
  Vikram: 'Which costs are included in your gross margin?',
  Arjun: 'What product change would make your delivery routes more efficient?',
}

export async function demoInvestor({ config }) {
  const operation = config.systemInstruction.match(/Current task: (\w+)/)?.[1]
  const name = config.systemInstruction.match(/^You are (\w+),/)?.[1]
  if (config.tools) return { functionCalls: [] }
  const responses = {
    question: { action: 'ASK_QUESTION', text: questions[name] ?? 'How many customers renew their subscriptions?' },
    reaction: { action: 'REACTION', text: 'That gives the panel more context about operations.' },
    evaluation: { team: 7, market: 8, traction: 7, unitEconomics: 6, valuation: 6,
      strengths: ['City-level traction'], concerns: ['Measure repeat purchases'], reasoning: 'Scripted demo assessment.' },
    investment: {
      action: ['Vikram', 'Meher'].includes(name) ? 'OFFER' : 'OUT',
      reason: 'Scripted ChaiCart demo decision.',
      offer: name === 'Vikram' ? offer(5000000, 7) : name === 'Meher' ? offer(4000000, 6) : null,
    },
    negotiation: { action: 'COUNTER', reason: 'Scripted ChaiCart demo counteroffer.', offer: offer(4500000, 6) },
    feedback: { summary: 'Tie the funding ask to measured delivery economics across all three cities.',
      strengths: ['Clear student segment'], improvements: ['Measure contribution margin by city'] },
  }
  return { text: JSON.stringify(responses[operation]) }
}

