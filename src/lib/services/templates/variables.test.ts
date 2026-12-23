import { describe, it, expect } from 'vitest'
import { PROMPT_TEMPLATES } from '#lib/services/prompts/templates/index.ts'
import { templateEngine } from './engine'
import { variableRegistry } from './variables'

// Literal placeholders the character-import prompts are written about, not variables.
const LITERAL_PLACEHOLDERS = new Set(['char', 'user'])

describe('the variable registry', () => {
  it('knows every variable a shipped template reads from its service', () => {
    const known = new Set(variableRegistry.getAllNames())
    const unknown = PROMPT_TEMPLATES.flatMap((t) =>
      [
        [t.id, t.content],
        [`${t.id}-user`, t.userContent],
      ].flatMap(([id, body]) =>
        (body ? (templateEngine.outsideVariables(body) ?? ['<does not parse>']) : [])
          .filter((name) => !known.has(name) && !LITERAL_PLACEHOLDERS.has(name))
          .map((name) => `${id}: ${name}`),
      ),
    )
    expect(unknown).toEqual([])
  })
})
