import { describe, expect, it } from 'vitest'
import { applyTurn } from '../../host/apply'
import { adjudicationSchema } from '../../host/adjudication'
import { createRules } from '../../host/creation'
import { formatCheck, formatStats } from '../../host/narrator'
import { buildRuleset } from '../../host/registry'
import { resolveAdjudication } from '../../host/resolve'
import { actor, d20Faces, fakeModule } from '../../host/testing'
import type { CheckRecord } from '../../host/types'
import { coreModule } from '.'
import { isStandardArray } from './abilities'

const ruleset = buildRuleset([coreModule], ['core'])

const grantor = fakeModule({
  id: 'grantor',
  label: '',
  description: '',
  grants: () => [
    { type: 'ability-bonus', ability: 'con', amount: 2, source: 'Dwarf' },
    { type: 'ability-bonus', ability: 'str', amount: 9, source: 'Giant' },
    { type: 'hit-die', sides: 10, source: 'Fighter' },
    { type: 'armor', base: 16, addDex: false, source: 'Chain mail' },
    { type: 'proficiency', skill: 'athletics', source: 'Fighter' },
    { type: 'save-proficiency', ability: 'con', source: 'Fighter' },
  ],
})

function hero() {
  return actor('hero', createRules(ruleset, 'sheet'), 'Mira')
}

function resolve(
  adjudication: Record<string, unknown>,
  faces: number[],
  target?: ReturnType<typeof hero>,
) {
  const me = hero()
  const outcome = resolveAdjudication(ruleset, adjudication, {
    actor: me,
    present: target ? [me, target] : [me],
    rng: d20Faces(...faces),
  })
  if (outcome.type !== 'check') throw new Error(`expected a check, got ${JSON.stringify(outcome)}`)
  return outcome.record
}

describe('core creation', () => {
  it('gives a sheet the default standard array, HP from a d8 and AC from DEX', () => {
    const core = ruleset.read(hero(), 'core')!
    expect(isStandardArray(core.abilities)).toBe(true)
    expect(core).toMatchObject({ level: 1, hp: 9, maxHp: 9, ac: 12, proficiencies: [] })
  })

  it('applies other modules’ grants, capping a score at 20', () => {
    const withGrants = buildRuleset([coreModule, grantor], ['core', 'grantor'])
    const core = withGrants.read(actor('h', createRules(withGrants, 'sheet')), 'core')!
    expect(core.abilities).toMatchObject({ str: 20, con: 15 })
    expect(core).toMatchObject({
      maxHp: 12,
      ac: 16,
      proficiencies: ['athletics'],
      saveProficiencies: ['con'],
    })
  })

  it('gives an NPC tens unless told otherwise', () => {
    const npc = createRules(ruleset, 'npc', { core: { hp: 7, ac: 13 } })
    expect(ruleset.read(actor('n', npc), 'core')).toMatchObject({ hp: 7, maxHp: 7, ac: 13 })
  })
})

describe('core checks', () => {
  it('adds the ability modifier and compares against the DC', () => {
    const record = resolve(
      { needsCheck: true, reason: 'r', kind: 'check', skill: 'stealth', dc: 15 },
      [13],
    )
    expect(record).toMatchObject({
      label: 'Stealth (DEX) check',
      modifier: 2,
      total: 15,
      dc: 15,
      outcome: 'success',
    })
  })

  it('adds proficiency for a proficient skill', () => {
    const withGrants = buildRuleset([coreModule, grantor], ['core', 'grantor'])
    const me = actor('h', createRules(withGrants, 'sheet'))
    const outcome = resolveAdjudication(
      withGrants,
      { needsCheck: true, reason: 'r', kind: 'check', skill: 'athletics', dc: 20 },
      { actor: me, present: [me], rng: d20Faces(10) },
    )
    expect(outcome.type === 'check' && outcome.record.modifier).toBe(5 + 2)
  })

  it('treats a natural 20 as an ordinary number without a crits module', () => {
    const record = resolve(
      { needsCheck: true, reason: 'r', kind: 'save', ability: 'cha', dc: 25 },
      [20],
    )
    expect(record).toMatchObject({ total: 19, outcome: 'failure' })
  })

  it('reports a check that cannot be resolved instead of guessing', () => {
    const me = hero()
    const input = { actor: me, present: [me], rng: d20Faces(10) }
    expect(resolveAdjudication(ruleset, { needsCheck: false, reason: 'easy' }, input)).toEqual({
      type: 'no-check',
      reason: 'easy',
    })
    expect(
      resolveAdjudication(ruleset, { needsCheck: true, reason: 'r', kind: 'check' }, input).type,
    ).toBe('invalid')
    expect(
      resolveAdjudication(
        ruleset,
        { needsCheck: true, reason: 'r', kind: 'teleport', dc: 5 },
        input,
      ).type,
    ).toBe('invalid')
  })

  it('offers only the kinds and effects of enabled modules to the adjudicator', () => {
    const schema = adjudicationSchema(ruleset)
    expect(schema.safeParse({ needsCheck: true, reason: 'r', kind: 'check' }).success).toBe(true)
    expect(schema.safeParse({ needsCheck: true, reason: 'r', kind: 'attack' }).success).toBe(false)
    expect(
      schema.safeParse({
        needsCheck: true,
        reason: 'r',
        effects: [{ type: 'condition', on: 'failure', to: 'actor' }],
      }).success,
    ).toBe(false)
  })
})

describe('core effects', () => {
  function failedClimb(): CheckRecord {
    return resolve(
      {
        needsCheck: true,
        reason: 'r',
        kind: 'check',
        skill: 'athletics',
        dc: 15,
        effects: [
          { type: 'damage', on: 'failure', to: 'actor', amount: 4 },
          { type: 'heal', on: 'success', to: 'actor', amount: 4 },
        ],
      },
      [3],
    )
  }

  it('keeps only the effects that follow the outcome, rolled into the record', () => {
    expect(failedClimb().effects).toEqual([
      { characterId: 'hero', effect: { type: 'damage', amount: 4 } },
    ])
  })

  it('rolls dice for an effect when the record is made, not when it is applied', () => {
    const record = resolve(
      {
        needsCheck: true,
        reason: 'r',
        kind: 'check',
        skill: 'athletics',
        dc: 30,
        effects: [{ type: 'damage', on: 'failure', to: 'actor', dice: '1d6' }],
      },
      // The d20 shows 2; the next value, 15 on a d20 scale, is a 5 on the d6.
      [2, 15],
    )
    expect(record.effects[0].effect).toEqual({ type: 'damage', dice: '1d6', amount: 5 })
  })

  it('applies damage and healing within 0 and max HP', () => {
    const me = hero()
    const hurt = applyTurn(ruleset, { record: failedClimb(), actors: [me], minutes: 0, turns: 1 })
    expect(ruleset.read(hurt.changed[0], 'core')?.hp).toBe(5)

    const huge = { ...failedClimb() }
    huge.effects = [{ characterId: 'hero', effect: { type: 'damage', amount: 99 } }]
    const dead = applyTurn(ruleset, { record: huge, actors: [me], minutes: 0, turns: 1 })
    expect(ruleset.read(dead.changed[0], 'core')?.hp).toBe(0)

    huge.effects = [{ characterId: 'hero', effect: { type: 'heal', amount: 99 } }]
    const healed = applyTurn(ruleset, { record: huge, actors: [me], minutes: 0, turns: 1 })
    expect(healed.changed).toEqual([])
  })

  it('skips an effect whose module is no longer enabled, and says so', () => {
    const none = buildRuleset([coreModule], [])
    const result = applyTurn(none, {
      record: failedClimb(),
      actors: [hero()],
      minutes: 0,
      turns: 1,
    })
    expect(result.changed).toEqual([])
    expect(result.skipped).toHaveLength(1)
  })

  it('carries a slice it does not know through untouched', () => {
    const me = hero()
    me.rules.modules = { ...me.rules.modules, ...({ spellbook: { spells: ['light'] } } as object) }
    const result = applyTurn(ruleset, { record: failedClimb(), actors: [me], minutes: 0, turns: 1 })
    expect((result.changed[0].rules.modules as Record<string, unknown>).spellbook).toEqual({
      spells: ['light'],
    })
  })
})

describe('core narration', () => {
  it('writes the stats line', () => {
    expect(formatStats(ruleset, hero())).toBe(
      'STR 15 (+2) DEX 14 (+2) CON 13 (+1) INT 12 (+1) WIS 10 (+0) CHA 8 (−1) · HP 9/9 · AC 12',
    )
  })

  it('writes a check block that says what happened and how to narrate it', () => {
    const record = resolve(
      {
        needsCheck: true,
        reason: 'r',
        kind: 'check',
        skill: 'athletics',
        dc: 15,
        effects: [{ type: 'damage', on: 'failure', to: 'actor', amount: 4 }],
      },
      [3],
    )
    expect(formatCheck(ruleset, record)).toBe(
      [
        'Athletics (STR) check: d20 3 + 2 = 5 vs DC 15 — FAILURE.',
        'Consequences: Mira takes 4 damage.',
        'Narrate the attempt failing. Do not soften or reverse the failure.',
      ].join('\n'),
    )
  })
})
