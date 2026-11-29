import { describe, expect, it } from 'vitest'
import * as z from 'zod'
import { coreModule } from '../modules/core'
import { applyTurn, raiseEvent } from './apply'
import { createRules } from './creation'
import { buildRuleset } from './registry'
import { resolveAdjudication } from './resolve'
import { actor, d20Faces, fakeModule } from './testing'

type Slice = { n: number }
const slice = z.object({ n: z.number() })
const own = (ctx: { own: unknown }) => (ctx.own as Slice | undefined) ?? { n: 0 }

// Raises a `nap` event once 60 minutes have passed in a turn; counts turns in its own slice.
const clock = fakeModule({
  id: 'clock',
  label: '',
  description: '',
  state: { schema: slice, init: () => ({ n: 0 }) },
  onTimePassed: (ctx: { own: unknown; minutes: number }) => ({
    state: { n: own(ctx).n + 1 },
    events: ctx.minutes >= 60 ? [{ type: 'nap' }] : [],
  }),
})

// Knows nothing about `clock`; only hears its event.
const sleeper = fakeModule({
  id: 'sleeper',
  label: '',
  description: '',
  state: { schema: slice, init: () => ({ n: 5 }) },
  on: { nap: () => ({ n: 0 }) },
})

const modules = [clock, sleeper]

describe('applyTurn: time and events', () => {
  const ruleset = buildRuleset(modules, ['clock', 'sleeper'])
  const read = ruleset.read as (a: unknown, id: string) => unknown
  const start = () => actor('hero', createRules(ruleset, 'sheet'))

  it('lets a module change its own slice as time passes, without raising an event', () => {
    const [after] = applyTurn(ruleset, { actors: [start()], minutes: 5, turns: 1 }).changed
    expect(read(after, 'clock')).toEqual({ n: 1 })
    expect(read(after, 'sleeper')).toEqual({ n: 5 })
  })

  it('delivers a raised event to every module that listens', () => {
    const [after] = applyTurn(ruleset, { actors: [start()], minutes: 90, turns: 1 }).changed
    expect(read(after, 'sleeper')).toEqual({ n: 0 })
  })

  it('raises an event by hand, as the Rest menu will', () => {
    const after = raiseEvent(ruleset, start(), { type: 'nap' } as never)
    expect(read(after, 'sleeper')).toEqual({ n: 0 })
  })

  it('still runs a listener whose raiser is switched off, which then never fires', () => {
    const alone = buildRuleset(modules, ['sleeper'])
    const result = applyTurn(alone, {
      actors: [actor('h', createRules(alone, 'sheet'))],
      minutes: 90,
      turns: 1,
    })
    expect(result.changed).toEqual([])
  })
})

describe('createRules: grants', () => {
  it('reaches a module whichever order the two are listed in', () => {
    const giver = fakeModule({
      id: 'giver',
      label: '',
      description: '',
      grants: () => [{ type: 'ability-bonus', ability: 'wis', amount: 2, source: 'test' }],
    })
    for (const order of [
      [giver, coreModule],
      [coreModule, giver],
    ]) {
      const ruleset = buildRuleset(order, ['giver', 'core'])
      const core = ruleset.read(actor('h', createRules(ruleset, 'sheet')), 'core')
      expect(core?.abilities.wis).toBe(12)
    }
  })
})

describe('resolveAdjudication: prepare', () => {
  it('lets a module stand in rules for a target that has none, and persist them as an effect', () => {
    const stub = fakeModule({
      id: 'stub',
      label: '',
      description: '',
      requires: ['core'],
      prepare: (ctx: { target?: { rules: { modules: object } } }) =>
        ctx.target && !('core' in ctx.target.rules.modules)
          ? { effects: [{ to: 'target', effect: { type: 'heal', amount: 0 } }] }
          : undefined,
    })
    const ruleset = buildRuleset([coreModule, stub], ['core', 'stub'])
    const hero = actor('hero', createRules(ruleset, 'sheet'))
    const stranger = actor('stranger', { v: 1, kind: 'npc', modules: {} }, 'Stranger')
    const outcome = resolveAdjudication(
      ruleset,
      {
        needsCheck: true,
        reason: 'r',
        kind: 'check',
        skill: 'insight',
        dc: 10,
        target: 'stranger',
      },
      { actor: hero, present: [hero, stranger], rng: d20Faces(15) },
    )
    expect(outcome.type === 'check' && outcome.record).toMatchObject({
      targetId: 'stranger',
      effects: [{ characterId: 'stranger', effect: { type: 'heal', amount: 0 } }],
    })
  })
})
