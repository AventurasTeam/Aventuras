import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { simulateCapture, SimulationRefusedError, type SimulationEdit } from '@/lib/probe'
import { RETRIEVAL_TYPES, type QuerySlot } from '@/lib/retrieval'
import { EMPTY_SIMULATION, type ProbeSimulation } from '@/lib/stores'

import {
  capturedValue,
  draftProblems,
  editOf,
  leavesFor,
  PANEL_LEAVES,
  shownValue,
  withBudgetsFilled,
  withLeafRestored,
  withLeafSet,
  type PanelLeaf,
} from './simulate-edit'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

type Draft = ProbeSimulation['draft']

const LORE = 'retrievalBudgets.lore'

/** Its turn asked by action, digest and summary, and had no asked-for query. */
const deep = () => CAPTURES.deep()

const drafted = (leaf: PanelLeaf, value: number | null): Draft => ({ [leaf]: value })

const edited = (
  payload: ProbeCapturePayload,
  ...edits: (readonly [PanelLeaf, number | null])[]
): ProbeSimulation =>
  edits.reduce<ProbeSimulation>(
    (step, [leaf, value]) => withLeafSet(step, payload, leaf, value),
    EMPTY_SIMULATION,
  )

describe("the panel's leaves", () => {
  it('are eighteen on a deep capture, in the order the panel draws them', () => {
    expect(leavesFor('deep').map(({ leaf, group }) => [leaf, group])).toEqual([
      ['retrievalBudgets.entities', 'budgets'],
      ['retrievalBudgets.lore', 'budgets'],
      ['retrievalBudgets.happenings', 'budgets'],
      ['retrievalBudgets.threads', 'budgets'],
      ['retrievalBudgets.chapters', 'budgets'],
      ['ranker.minScoreThreshold', 'threshold'],
      ['ranker.weights.action', 'weights'],
      ['ranker.weights.digest', 'weights'],
      ['ranker.weights.summary', 'weights'],
      ['ranker.weights.direct', 'weights'],
      ['ranker.lambda.entities', 'decay'],
      ['ranker.lambda.happenings', 'decay'],
      ['ranker.lambda.threads', 'decay'],
      ['ranker.kwBoost', 'boosts'],
      ['ranker.chapterBoost', 'boosts'],
      ['ranker.pinBoost.lore', 'boosts'],
      ['ranker.tauRevive', 'revival'],
      ['ranker.lambdaDiv', 'revival'],
    ])
    expect(PANEL_LEAVES).toEqual(leavesFor('deep'))
  })

  it('are the first six on a light capture', () => {
    expect(leavesFor('light')).toEqual(PANEL_LEAVES.slice(0, 6))
  })

  it('take whole numbers in the budgets alone', () => {
    const whole = PANEL_LEAVES.filter(({ integer }) => integer)
    expect(whole).toEqual(PANEL_LEAVES.slice(0, 5))
  })
})

describe('what an input shows', () => {
  it('is each captured value while nothing is edited', () => {
    const { params } = deep()
    const { retrievalBudgets, ranker } = params
    const captured = [
      retrievalBudgets.entities,
      retrievalBudgets.lore,
      retrievalBudgets.happenings,
      retrievalBudgets.threads,
      retrievalBudgets.chapters,
      ranker.minScoreThreshold,
      ranker.weights.action,
      ranker.weights.digest,
      ranker.weights.summary,
      ranker.weights.direct,
      ranker.lambda.entities,
      ranker.lambda.happenings,
      ranker.lambda.threads,
      ranker.kwBoost,
      ranker.chapterBoost,
      ranker.pinBoost.lore,
      ranker.tauRevive,
      ranker.lambdaDiv,
    ]
    expect(PANEL_LEAVES.map(({ leaf }) => capturedValue(params, leaf))).toEqual(captured)
    expect(PANEL_LEAVES.map(({ leaf }) => shownValue(params, {}, leaf))).toEqual(captured)
  })

  it.each([900, null, Number.NaN])('is the edit once there is one, %s included', (value) => {
    expect(shownValue(deep().params, drafted(LORE, value), LORE)).toBe(value)
  })

  it('is nothing for a captured budget that is no number', () => {
    const { params } = SIM_CASES.nullBudget.payload()
    expect(capturedValue(params, LORE)).toBeNull()
  })

  // Storage turns a NaN into null: only a payload never stored still holds one.
  it('is nothing for a captured budget still NaN, never stored', () => {
    const { params } = buildFixtureCapture({ budgets: { lore: Number.NaN } })
    expect(params.retrievalBudgets.lore).toBeNaN()
    expect(capturedValue(params, LORE)).toBeNull()
  })
})

type Range = {
  below: number
  min: number
  max: number
  above: number
  /** Whose the top end is: past the panel's own, the engine still takes the value. */
  ceiling: 'engine' | 'panel'
}
const BUDGET: Range = { below: -1, min: 0, max: 2 ** 53 - 1, above: 2 ** 53, ceiling: 'panel' }
const SHARE: Range = {
  below: -Number.MIN_VALUE,
  min: 0,
  max: 1,
  above: 1 + Number.EPSILON,
  ceiling: 'engine',
}
const WEIGHT: Range = {
  below: -Number.MIN_VALUE,
  min: 0,
  max: 100,
  above: 100.000001,
  ceiling: 'panel',
}
const UP_TO_TEN: Range = {
  below: -Number.MIN_VALUE,
  min: 0,
  max: 10,
  above: 10.000001,
  ceiling: 'panel',
}
const RANGES: Record<PanelLeaf, Range> = {
  'retrievalBudgets.entities': BUDGET,
  'retrievalBudgets.lore': BUDGET,
  'retrievalBudgets.happenings': BUDGET,
  'retrievalBudgets.threads': BUDGET,
  'retrievalBudgets.chapters': BUDGET,
  'ranker.minScoreThreshold': SHARE,
  'ranker.weights.action': WEIGHT,
  'ranker.weights.digest': WEIGHT,
  'ranker.weights.summary': WEIGHT,
  'ranker.weights.direct': WEIGHT,
  'ranker.lambda.entities': UP_TO_TEN,
  'ranker.lambda.happenings': UP_TO_TEN,
  'ranker.lambda.threads': UP_TO_TEN,
  'ranker.kwBoost': UP_TO_TEN,
  'ranker.chapterBoost': { ...UP_TO_TEN, below: 1 - Number.EPSILON, min: 1 },
  'ranker.pinBoost.lore': UP_TO_TEN,
  'ranker.tauRevive': SHARE,
  'ranker.lambdaDiv': { ...SHARE, below: Number.EPSILON / 2, min: Number.EPSILON },
}

/** The field the engine refuses as out of range with this one leaf edited, or null. */
function refusedField(leaf: PanelLeaf, value: number): string | null {
  try {
    simulateCapture(deep(), editOf(drafted(leaf, value)))
    return null
  } catch (error) {
    if (!(error instanceof SimulationRefusedError)) throw error
    const { refusal } = error
    if (refusal.reason !== 'out-of-range') throw error
    return refusal.field
  }
}

describe.each(Object.keys(RANGES) as PanelLeaf[])('%s', (leaf) => {
  const { below, min, max, above, ceiling } = RANGES[leaf]
  const problems = (value: number | null) => draftProblems(deep(), drafted(leaf, value))

  it('is sound at each bound and out of range just past it', () => {
    expect([min, max].map(problems)).toEqual([{}, {}])
    expect([below, above].map(problems)).toEqual([{ [leaf]: 'range' }, { [leaf]: 'range' }])
  })

  it('is bad while empty and while it holds text that is no number', () => {
    expect(problems(null)).toEqual({ [leaf]: 'empty' })
    expect(problems(Number.NaN)).toEqual({ [leaf]: 'unreadable' })
  })

  it("lies inside the engine's own range", () => {
    expect([min, max].map((value) => refusedField(leaf, value))).toEqual([null, null])
    expect(refusedField(leaf, below)).toBe(leaf)
    expect(refusedField(leaf, above)).toBe(ceiling === 'engine' ? leaf : null)
  })
})

describe('the problems of a draft', () => {
  it('has none with nothing edited', () => {
    expect(draftProblems(deep(), {})).toEqual({})
  })

  it('refuses a fraction where a whole number is wanted, and there alone', () => {
    expect(draftProblems(deep(), { [LORE]: 10.5, 'ranker.kwBoost': 0.5 })).toEqual({
      [LORE]: 'fraction',
    })
  })

  it('names every bad value at once, not the first', () => {
    const draft: Draft = { [LORE]: null, 'retrievalBudgets.threads': 90, 'ranker.tauRevive': 2 }
    expect(draftProblems(deep(), draft)).toEqual({ [LORE]: 'empty', 'ranker.tauRevive': 'range' })
  })

  it("never holds a captured value to the panel's own bounds", () => {
    const heavy = buildFixtureCapture({
      mode: 'deep',
      ranker: { weights: { action: 500, digest: 0.25, summary: 0.2, direct: 0.25 } },
    })
    expect(draftProblems(heavy, {})).toEqual({})
    expect(draftProblems(heavy, drafted('ranker.weights.action', 501))).toEqual({
      'ranker.weights.action': 'range',
    })
  })

  it('marks a captured budget the engine would refuse, though nobody edited it', () => {
    expect(draftProblems(SIM_CASES.nullBudget.payload(), {})).toEqual({ [LORE]: 'empty' })

    const payload = deep()
    const { params } = payload
    const negative: ProbeCapturePayload = {
      ...payload,
      params: { ...params, retrievalBudgets: { ...params.retrievalBudgets, lore: -5 } },
    }
    expect(draftProblems(negative, {})).toEqual({ [LORE]: 'range' })
  })
})

const weightsAt = <T>(value: T, slots: readonly QuerySlot[]) =>
  Object.fromEntries(slots.map((slot) => [`ranker.weights.${slot}`, value]))
const zeroed = (...slots: QuerySlot[]): Draft => weightsAt(0, slots)

describe('weights that leave every query of the turn at 0', () => {
  const asked = () => buildFixtureCapture({ mode: 'deep', queries: { emitted: [{}] } })
  const noDigest = () => buildFixtureCapture({ mode: 'deep', queries: { digest: false } })

  // A weight whose query the turn lacks stays unmarked, whatever it holds.
  it.each<[string, () => ProbeCapturePayload, QuerySlot[]]>([
    ['with all four queries', asked, ['action', 'digest', 'summary', 'direct']],
    ['with no asked-for query', deep, ['action', 'digest', 'summary']],
    ['with neither a digest nor an asked-for query', noDigest, ['action', 'summary']],
  ])('are all marked on a turn %s, and none with one of them kept', (_, payload, slots) => {
    expect(draftProblems(payload(), zeroed(...slots))).toEqual(weightsAt('zero-weights', slots))
    expect(draftProblems(payload(), zeroed(...slots.slice(1)))).toEqual({})
  })

  it('count a weight the capture already holds at 0', () => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      ranker: { weights: { action: 0.5, digest: 0.5, summary: 0, direct: 0.25 } },
    })
    expect(draftProblems(payload, zeroed('action', 'digest'))).toEqual(
      weightsAt('zero-weights', ['action', 'digest', 'summary']),
    )
  })

  it('mark nothing on a light capture, which re-weighs no query', () => {
    const still = (mode: 'light' | 'deep') =>
      buildFixtureCapture({
        mode,
        ranker: { weights: { action: 0, digest: 0, summary: 0, direct: 0 } },
      })
    const light = still('light')

    expect(draftProblems(light, {})).toEqual({})
    expect(edited(light, [LORE, 900]).applied).toStrictEqual({ budgets: { lore: 900 } })
    expect(draftProblems(still('deep'), {})).toEqual(
      weightsAt('zero-weights', ['action', 'digest', 'summary']),
    )
  })

  it('leave the last result standing', () => {
    const payload = deep()
    const two = edited(payload, ['ranker.weights.action', 0], ['ranker.weights.digest', 0])
    const three = withLeafSet(two, payload, 'ranker.weights.summary', 0)

    expect(two.applied).toStrictEqual({ ranker: { weights: { action: 0, digest: 0 } } })
    expect(three.draft).toStrictEqual(zeroed('action', 'digest', 'summary'))
    expect(three.applied).toBe(two.applied)
  })
})

describe('editOf', () => {
  it('nests every leaf where the simulator reads it', () => {
    const draft: Draft = Object.fromEntries(PANEL_LEAVES.map(({ leaf }, i) => [leaf, i + 1]))
    expect(editOf(draft)).toStrictEqual({
      budgets: { entities: 1, lore: 2, happenings: 3, threads: 4, chapters: 5 },
      ranker: {
        minScoreThreshold: 6,
        weights: { action: 7, digest: 8, summary: 9, direct: 10 },
        lambda: { entities: 11, happenings: 12, threads: 13 },
        kwBoost: 14,
        chapterBoost: 15,
        pinBoost: { lore: 16 },
        tauRevive: 17,
        lambdaDiv: 18,
      },
    } satisfies SimulationEdit)
  })

  it('holds no empty group', () => {
    expect(editOf({})).toStrictEqual({})
    expect(editOf(drafted('ranker.kwBoost', 0))).toStrictEqual({ ranker: { kwBoost: 0 } })
  })
})

describe('setting a leaf', () => {
  it('drafts it and applies it', () => {
    expect(edited(deep(), [LORE, 900])).toStrictEqual({
      draft: { [LORE]: 900 },
      applied: { budgets: { lore: 900 } },
    })
  })

  it('keeps the last good edit whole while any value is bad, and catches up once none is', () => {
    const payload = deep()
    const good = edited(payload, [LORE, 900])
    const bad = withLeafSet(good, payload, 'retrievalBudgets.entities', null)
    const besideBad = withLeafSet(bad, payload, 'ranker.kwBoost', 0.3)

    expect(besideBad.draft).toStrictEqual({
      [LORE]: 900,
      'retrievalBudgets.entities': null,
      'ranker.kwBoost': 0.3,
    })
    expect(bad.applied).toBe(good.applied)
    expect(besideBad.applied).toBe(good.applied)

    const mended = withLeafSet(besideBad, payload, 'retrievalBudgets.entities', 700)
    expect(mended.applied).toStrictEqual({
      budgets: { entities: 700, lore: 900 },
      ranker: { kwBoost: 0.3 },
    })
  })

  it('back at its captured value drops it from the draft', () => {
    const payload = deep()
    const step = edited(payload, [LORE, 900], ['ranker.kwBoost', 0.3])

    expect(withLeafSet(step, payload, LORE, payload.params.retrievalBudgets.lore)).toStrictEqual({
      draft: { 'ranker.kwBoost': 0.3 },
      applied: { ranker: { kwBoost: 0.3 } },
    })
  })

  // NaN is not equal to itself: compared with `===`, each key typed into bad text would write.
  it.each([900, null, Number.NaN])('to the %s it holds returns the very step', (value) => {
    const payload = deep()
    const step = edited(payload, [LORE, value])
    expect(withLeafSet(step, payload, LORE, value)).toBe(step)
  })

  it('that was never edited to its captured value returns the very step', () => {
    const payload = deep()
    const captured = payload.params.retrievalBudgets.lore
    expect(withLeafSet(EMPTY_SIMULATION, payload, LORE, captured)).toBe(EMPTY_SIMULATION)
  })
})

describe('a value typed as -0', () => {
  it('stays -0 in the draft and is applied as 0', () => {
    const step = edited(deep(), [LORE, -0])
    expect(Object.is(step.draft[LORE], -0)).toBe(true)
    expect(Object.is(step.applied.budgets?.lore, 0)).toBe(true)
  })

  it('over a captured 0 is drafted, and applied as a 0 that marks no type', () => {
    // Keyword matches: a lore budget the simulator counted as edited would mark Lore.
    const payload = buildFixtureCapture({
      mode: 'deep',
      budgets: { lore: 0 },
      keyword: {
        mode: 'inject',
        matches: [
          {
            type: 'lore',
            id: 'lo_match',
            name: 'The river rights',
            terms: ['accord'],
            priority: 1,
          },
        ],
      },
    })
    const step = edited(payload, [LORE, -0])
    expect(Object.is(step.draft[LORE], -0)).toBe(true)
    expect(Object.is(step.applied.budgets?.lore, 0)).toBe(true)
    const { types } = simulateCapture(payload, step.applied)
    for (const type of RETRIEVAL_TYPES) {
      expect(types[type], type).toMatchObject({ status: 'simulated', faithful: true })
    }
    // A 0 without the sign is the captured value again.
    expect(withLeafSet(step, payload, LORE, 0).draft).toStrictEqual({})
  })

  it('counts as 0 for the zero-weights rule on a deep capture', () => {
    const payload = deep()
    const step = edited(
      payload,
      ['ranker.weights.action', -0],
      ['ranker.weights.digest', -0],
      ['ranker.weights.summary', -0],
    )
    expect(draftProblems(payload, step.draft)).toEqual(
      weightsAt('zero-weights', ['action', 'digest', 'summary']),
    )
    // The two set before the third were applied, without their sign.
    expect(Object.is(step.applied.ranker?.weights?.action, 0)).toBe(true)
  })
})

describe('restoring a leaf', () => {
  it('drops its edit, a bad one too, and keeps the others', () => {
    const payload = deep()
    const step = edited(payload, ['ranker.kwBoost', 0.3], [LORE, Number.NaN])

    expect(withLeafRestored(step, payload, LORE)).toStrictEqual({
      draft: { 'ranker.kwBoost': 0.3 },
      applied: { ranker: { kwBoost: 0.3 } },
    })
  })

  it('returns the very step when it holds no edit', () => {
    expect(withLeafRestored(EMPTY_SIMULATION, deep(), LORE)).toBe(EMPTY_SIMULATION)
  })
})

describe('filling the five budgets', () => {
  it('drafts those that differ from the captured ones and drops the edits of those that do not', () => {
    const payload = deep()
    const { retrievalBudgets } = payload.params
    const step = edited(payload, ['retrievalBudgets.entities', 1], ['ranker.kwBoost', 0.3])

    expect(
      withBudgetsFilled(step, payload, { ...retrievalBudgets, lore: 900, threads: 100 }),
    ).toStrictEqual({
      draft: { [LORE]: 900, 'retrievalBudgets.threads': 100, 'ranker.kwBoost': 0.3 },
      applied: { budgets: { lore: 900, threads: 100 }, ranker: { kwBoost: 0.3 } },
    })
  })

  it('returns the very step when it already shows them', () => {
    const payload = deep()
    const budgets = { ...payload.params.retrievalBudgets, lore: 900 }
    const step = withBudgetsFilled(EMPTY_SIMULATION, payload, budgets)
    expect(withBudgetsFilled(step, payload, budgets)).toBe(step)
  })
})

describe('a captured budget that is no number', () => {
  it('is repaired by an edit, and marked again once that edit is emptied', () => {
    const payload = SIM_CASES.nullBudget.payload()
    const repaired = edited(payload, [LORE, 400])
    expect(draftProblems(payload, repaired.draft)).toEqual({})
    expect(repaired.applied).toStrictEqual({ budgets: { lore: 400 } })

    const emptied = withLeafSet(repaired, payload, LORE, null)
    expect(emptied.draft).toStrictEqual({})
    expect(draftProblems(payload, emptied.draft)).toEqual({ [LORE]: 'empty' })
    expect(emptied.applied).toBe(repaired.applied)
  })

  it('holds back every other edit until it is repaired', () => {
    const payload = SIM_CASES.nullBudget.payload()
    expect(edited(payload, ['retrievalBudgets.threads', 90]).applied).toStrictEqual({})
  })
})

describe('a step read again after the hub drew something else', () => {
  it('still marks its unreadable text, keeps its last good edit, and is cleared by a restore', () => {
    const payload = deep()
    const step = edited(payload, [LORE, 900], ['ranker.tauRevive', Number.NaN])

    expect(shownValue(payload.params, step.draft, 'ranker.tauRevive')).toBeNaN()
    expect(draftProblems(payload, step.draft)).toEqual({ 'ranker.tauRevive': 'unreadable' })
    expect(step.applied).toStrictEqual({ budgets: { lore: 900 } })
    expect(withLeafRestored(step, payload, 'ranker.tauRevive')).toStrictEqual(
      edited(payload, [LORE, 900]),
    )
  })

  it('still holds a valid value too small to print as plain decimals', () => {
    const payload = deep()
    const leaf = 'ranker.lambda.entities'
    const step = edited(payload, [leaf, 0.0000001])

    expect(draftProblems(payload, step.draft)).toEqual({})
    expect(step.applied).toStrictEqual({ ranker: { lambda: { entities: 0.0000001 } } })
    const again = shownValue(payload.params, step.draft, leaf)
    expect(withLeafSet(step, payload, leaf, again)).toBe(step)
  })
})

/** Fails on a score that isn't finite, and on a blend outside its row's own similarities. */
function expectSoundScores(payload: ProbeCapturePayload, edit: SimulationEdit): void {
  const { types } = simulateCapture(payload, edit)
  const rows = RETRIEVAL_TYPES.flatMap((type) => {
    const simulated = types[type]
    if (simulated.status !== 'simulated') throw new Error(`${type} was refused`)
    return simulated.rows
  })
  expect(rows.length).toBeGreaterThan(0)
  for (const { captured, simulated } of rows) {
    const { sim_blend, recency_factor, kw_boost_value, final_score, mmr_score } = simulated
    const scores = [sim_blend, recency_factor, kw_boost_value, final_score, mmr_score]
    expect(scores.map(Number.isFinite), captured.target_id).toEqual(scores.map(() => true))
    // An absent query's null read as 0 would hide a blend that overflowed to 0.
    const sims = captured.sims.filter((sim) => sim !== null)
    // Equal similarities make the range a point, which rounding can miss by a bit.
    expect(sim_blend, captured.target_id).toBeGreaterThanOrEqual(Math.min(...sims) - 1e-9)
    expect(sim_blend, captured.target_id).toBeLessThanOrEqual(Math.max(...sims) + 1e-9)
  }
}

describe('the ceilings', () => {
  it('keep every score finite and every blend sound with each weight, decay and boost at its own', () => {
    const payload = SIM_CASES.scoreMoves.payload()
    const raised = PANEL_LEAVES.filter(({ group }) =>
      ['weights', 'decay', 'boosts'].includes(group),
    )
    expect(raised).toHaveLength(10)
    const draft: Draft = Object.fromEntries(raised.map(({ leaf, max }) => [leaf, max]))
    expect(draftProblems(payload, draft)).toEqual({})
    expectSoundScores(payload, editOf(draft))
  })
})
