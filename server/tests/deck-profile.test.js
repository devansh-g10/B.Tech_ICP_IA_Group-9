import { it, expect } from 'vitest'
import { groundedProfile, readDeck, profileSchema } from '../src/services/deck-profile.js'

const text = 'Sector: EdTech. Monthly revenue: ₹4.2 lakh. Raising ₹50 L for 5% equity. Users: 2,000.'
const field = (value, quote) => ({ value, quote })
it('normalizes supported INR units, preserves source evidence and leaves unknowns blank', () => {
  const { profile, evidence } = groundedProfile(text, {
    sector: field('EdTech', 'Sector: EdTech'), monthlyRevenue: field('₹4.2 lakh', 'Monthly revenue: ₹4.2 lakh'),
    askAmount: field('₹50 L', 'Raising ₹50 L for 5% equity'), equityPct: field('5%', '5% equity'),
    users: field('2,000', 'Users: 2,000'), stage: field('Series A', 'Stage: Series A'),
  })
  expect(profile).toEqual({ name: null, stage: null, sector: 'EdTech', monthlyRevenue: 420000,
    askAmount: 5000000, equityPct: 5, users: 2000, grossMarginPct: null })
  expect(evidence.monthlyRevenue).toContain('₹4.2 lakh')
  expect(evidence.stage).toBeUndefined()
})
it.each([
  ['Monthly revenue: $200', '$200'], ['Annual revenue: ₹100 crore', '₹100 crore'],
  ['Monthly revenue: ₹50 lakh', '₹50'], ['Monthly revenue: ₹50.25', '₹50'],
])('drops unsupported or incomplete evidence in %s', (quote, value) => {
  expect(groundedProfile(quote, { monthlyRevenue: field(value, quote) }).profile.monthlyRevenue).toBeNull()
})
it('requires a positive ask and an equity percentage up to 100 on confirmation', () => {
  const draft = groundedProfile('', {}).profile
  const complete = { ...draft, name: 'ABC', sector: 'EdTech', askAmount: 5000000, equityPct: 5 }
  expect(profileSchema.safeParse(complete).success).toBe(true)
  for (const changes of [{ name: ' ' }, { askAmount: 0 }, { equityPct: 101 }, { users: -1 }]) {
    expect(profileSchema.safeParse({ ...complete, ...changes }).success).toBe(false)
  }
})
it('rejects missing and non-PDF input', async () => {
  for (const data of [undefined, Buffer.from('a text file')]) {
    await expect(readDeck(data)).rejects.toMatchObject({ code: 'INVALID_PDF' })
  }
})

function sampleDeck(message) {
  const content = 'BT /F1 12 Tf 50 700 Td (' + message + ') Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  for (const [i, obj] of objects.entries()) {
    offsets.push(pdf.length)
    pdf += (i + 1) + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const xref = pdf.length
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF')
}
it('reads real PDF page text', async () => expect(await readDeck(sampleDeck('Sector: EdTech'))).toContain('Sector: EdTech'))
it('rejects a PDF without extractable text', async () => {
  await expect(readDeck(sampleDeck(''))).rejects.toMatchObject({ code: 'EMPTY_DECK' })
})
