import { describe, expect, it } from 'vitest'
import { applyTurn } from '../host/apply'
import { createRules } from '../host/creation'
import { formatCheck, formatStats } from '../host/narrator'
import { buildRuleset } from '../host/registry'
import { resolveAdjudication } from '../host/resolve'
import { seededRng } from '../host/dice'
import { actor, validSubsets } from '../host/testing'
import { RULES_MODULES } from '.'

// Any shipped module must be removable: every valid subset plays a whole turn.
describe.each(
  validSubsets(RULES_MODULES).map((s) => [s.map((m) => m.id).join(', ') || '(none)', s]),
)('rules modules: %s', (_name, subset) => {
  const ruleset = buildRuleset(
    RULES_MODULES,
    subset.map((m) => m.id),
  )

  it('creates characters, resolves a check, applies the turn and narrates it', () => {
    const hero = actor('hero', createRules(ruleset, 'sheet'), 'Mira')
    const guard = actor('guard', createRules(ruleset, 'npc'), 'Guard')
    const kind = ruleset.kinds[0]
    const adjudication = kind
      ? {
          needsCheck: true,
          reason: 'scripted',
          kind,
          skill: 'stealth',
          ability: 'dex',
          dc: 12,
          target: 'Guard',
        }
      : { needsCheck: false, reason: 'no rules for rolls' }

    const outcome = resolveAdjudication(ruleset, adjudication, {
      actor: hero,
      present: [hero, guard],
      rng: seededRng(subset.length + 1),
    })
    expect(outcome.type).not.toBe('invalid')

    const record = outcome.type === 'check' ? outcome.record : null
    if (record) expect(formatCheck(ruleset, record)).toContain(record.label)
    const result = applyTurn(ruleset, { record, actors: [hero, guard], minutes: 600, turns: 1 })
    expect(result.skipped).toEqual([])
    expect(typeof formatStats(ruleset, hero)).toBe('string')
  })
})
