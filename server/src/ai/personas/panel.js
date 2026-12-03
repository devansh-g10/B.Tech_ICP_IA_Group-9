import { readFileSync } from 'node:fs'

const personas = JSON.parse(readFileSync(new URL('./sharks.json', import.meta.url), 'utf8'))

export const personaList = personas
export const personaSlugs = personas.map((persona) => persona.slug)

export function findPersona(slug) {
  return personas.find((persona) => persona.slug === slug) ?? null
}
