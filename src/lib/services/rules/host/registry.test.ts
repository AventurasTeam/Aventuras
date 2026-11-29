import { describe, expect, it } from 'vitest'
import * as z from 'zod'
import { buildRuleset, RulesetError, validateModules } from './registry'
import { actor, fakeModule } from './testing'

const dc = z.number().optional()
const params = (shape: z.ZodRawShape) => z.object(shape)
const resolver = (shape: z.ZodRawShape = {}) => ({
  params: params(shape),
  label: () => 'x',
  resolve: () => ({ outcome: 'success', modifier: 0, total: 0 }),
})

const base = fakeModule({ id: 'base', label: '', description: '' })
const needsBase = fakeModule({ id: 'needs-base', label: '', description: '', requires: ['base'] })

describe('validateModules', () => {
  it('accepts a set whose requirements are inside it', () => {
    expect(validateModules([base, needsBase], ['base', 'needs-base'])).toEqual([])
  })

  it('refuses an unknown or repeated id', () => {
    expect(validateModules([base], ['base', 'base', 'ghost'])).toEqual([
      { type: 'duplicate-module', id: 'base' },
      { type: 'unknown-module', id: 'ghost' },
    ])
  })

  it('refuses a module whose requirement is off', () => {
    expect(validateModules([base, needsBase], ['needs-base'])).toEqual([
      { type: 'missing-requirement', id: 'needs-base', requires: 'base' },
    ])
  })

  it('refuses a dependency loop', () => {
    const a = fakeModule({ id: 'a', label: '', description: '', requires: ['b'] })
    const b = fakeModule({ id: 'b', label: '', description: '', requires: ['a'] })
    expect(validateModules([a, b], ['a', 'b'])).toContainEqual({
      type: 'cycle',
      ids: ['a', 'b', 'a'],
    })
  })

  it('refuses two modules claiming one check kind or effect type', () => {
    const one = fakeModule({
      id: 'one',
      label: '',
      description: '',
      resolvers: { probe: resolver() },
    })
    const two = fakeModule({
      id: 'two',
      label: '',
      description: '',
      resolvers: { probe: resolver() },
    })
    expect(validateModules([one, two], ['one', 'two'])).toEqual([
      { type: 'duplicate-claim', claim: 'kind', name: 'probe', modules: ['one', 'two'] },
    ])
  })

  it('lets modules share an adjudicator field only by sharing its schema', () => {
    const one = fakeModule({
      id: 'one',
      label: '',
      description: '',
      resolvers: { a: resolver({ dc }) },
    })
    const same = fakeModule({
      id: 'same',
      label: '',
      description: '',
      resolvers: { b: resolver({ dc }) },
    })
    const other = fakeModule({
      id: 'other',
      label: '',
      description: '',
      adjudication: { fields: { dc: z.string() } },
    })
    expect(validateModules([one, same], ['one', 'same'])).toEqual([])
    expect(validateModules([one, other], ['one', 'other'])).toEqual([
      { type: 'duplicate-claim', claim: 'field', name: 'dc', modules: ['one', 'other'] },
    ])
  })

  it('refuses a field the host reserves', () => {
    const greedy = fakeModule({
      id: 'greedy',
      label: '',
      description: '',
      adjudication: { fields: { reason: z.string() } },
    })
    expect(validateModules([greedy], ['greedy'])).toEqual([
      { type: 'reserved-field', name: 'reason', module: 'greedy' },
    ])
  })
})

describe('buildRuleset', () => {
  it('throws the problems for an invalid set', () => {
    expect(() => buildRuleset([needsBase], ['needs-base'])).toThrow(RulesetError)
  })

  it('orders each module after what it requires, whatever order it was listed in', () => {
    const ruleset = buildRuleset([needsBase, base], ['needs-base', 'base'])
    expect(ruleset.ids).toEqual(['base', 'needs-base'])
  })

  it('reads a slice through its module schema, and nothing for a module that is off', () => {
    const counter = fakeModule({
      id: 'counter',
      label: '',
      description: '',
      state: { schema: z.object({ n: z.number() }) },
    })
    const on = buildRuleset([counter], ['counter'])
    const off = buildRuleset([counter], [])
    const read = (rules: unknown) =>
      (on.read as (a: unknown, id: string) => unknown)(
        actor('c', { v: 1, kind: 'sheet', modules: { counter: rules } as never }),
        'counter',
      )
    expect(read({ n: 3 })).toEqual({ n: 3 })
    expect(read({ n: 'three' })).toBeUndefined()
    expect(
      (off.read as (a: unknown, id: string) => unknown)(
        actor('c', { v: 1, kind: 'sheet', modules: { counter: { n: 3 } } as never }),
        'counter',
      ),
    ).toBeUndefined()
  })
})
