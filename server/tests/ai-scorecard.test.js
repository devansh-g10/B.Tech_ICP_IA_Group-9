import { describe, expect, it, vi } from 'vitest'
import { createInvestorAgent } from '../src/ai/agents/investor.js'
import { offerFitsPanel, validTerms } from '../src/ai/agents/offers.js'
import { qnaFinished, questionIsNew, questionIsRelevant, selectInvestor } from '../src/ai/graph/turns.js'
import { moderateInput, sanitizeOutput } from '../src/ai/guardrails/content.js'
import { findPersona, personaSlugs } from '../src/ai/personas/panel.js'

describe('AI personas and orchestrator turns', () => {
  it('loads all five official shark personas matching stage portraits', () => {
    expect(personaSlugs).toEqual(['vikram', 'meher', 'kabir', 'naina', 'arjun'])
    expect(findPersona('vikram')?.questions.length).toBeGreaterThan(0)
  })

  it('selects relevant sharks with fairness penalty and respects max turns', () => {
    const panel = personaSlugs.map((slug, idx) => ({
      sharkId: 's' + idx,
      name: findPersona(slug).name,
      persona: findPersona(slug),
    }))
    const state = {
      startup: { sector: 'SaaS', industry: 'B2B' },
      founderPitch: 'We build B2B SaaS workflows.',
      turns: [{ sharkId: 's3', text: 'What is CAC?' }],
      questionLimit: 10,
      panel,
    }
    const next = selectInvestor(state)
    expect(next.sharkId).not.toBe('s3')
    expect(questionIsNew('What is your gross margin?', state.turns)).toBe(true)
    expect(questionIsNew('what is cac?', state.turns)).toBe(false)
    expect(questionIsRelevant('What is your gross margin?', state)).toBe(true)
    expect(qnaFinished({ ...state, turns: Array.from({ length: 10 }, () => ({ sharkId: 's0' })) })).toBe(true)
  })
})

describe('AI agent repair, guardrails, and offer validation', () => {
  it('retries invalid JSON once and returns repaired structured output', async () => {
    const generate = vi.fn()
      .mockResolvedValueOnce({ text: 'not json' })
      .mockResolvedValueOnce({ text: JSON.stringify({ action: 'ASK_QUESTION', text: 'What is your CAC?' }) })
    const agent = createInvestorAgent({ generate, trace: async (_n, _m, fn) => fn() })
    const result = await agent('question', { pitchId: 'p1', startup: {}, founderPitch: 'Hi', turns: [] }, {
      sharkId: 's1', name: 'Vikram', remainingBudget: 1000000, persona: findPersona('vikram'),
    })
    expect(generate).toHaveBeenCalledTimes(2)
    expect(result).toEqual({ action: 'ASK_QUESTION', text: 'What is your CAC?' })
  })

  it('blocks abusive inputs and sanitizes outputs', () => {
    expect(() => moderateInput('You are an idiot')).toThrow(/professional/i)
    expect(sanitizeOutput('This is a scam idea')).toBe('This is a [redacted] idea')
  })

  it('validates instrument rules and joint partner contributions', () => {
    expect(validTerms({
      instrument: 'EQUITY', amount: 5000000, equity: 10,
      annualInterest: 0, termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [],
    })).toBe(true)
    expect(validTerms({
      instrument: 'EQUITY', amount: 5000000, equity: 0,
      annualInterest: 0, termMonths: 0, royaltyRate: 0, royaltyCap: 0, partners: [],
    })).toBe(false)
    expect(offerFitsPanel({
      amount: 5000000, equity: 10,
      terms: { partners: [{ sharkId: 's1', contribution: 3000000 }, { sharkId: 's2', contribution: 2000000 }] },
    }, [{ shark: 's1', remainingBudget: 4000000 }, { shark: 's2', remainingBudget: 2500000 }])).toBe(true)
  })
})
