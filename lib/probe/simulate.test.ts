import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, ProbeCapturePayload } from '@/lib/db'
import {
  mergeRankerParams,
  simulateCapture,
  SimulationRefusedError,
  type SimulatedSeat,
  type SimulatedValues,
  type SimulationEdit,
  type SimulationRefusal,
  type SimulationResult,
  type TypeSimulation,
  type UnfaithfulReason,
} from '@/lib/probe'
import {
  RETRIEVAL_TYPES,
  TYPE_OF_KIND,
  type RankedType,
  type RankerParams,
  type RetrievalType,
} from '@/lib/retrieval'
import { perType } from '@/lib/retrieval/__tests__/outcome'

import { without } from './__tests__/fixtures'
import {
  allFixtures,
  chapterlessFixture,
  chapterOrderFixture,
  chapterTailFixture,
  fixtureNamed,
  kwOffFixture,
  latchFixture,
  liftFixture,
  oracleRank,
  passFixture,
  tailsFixture,
  type SimFixture,
} from './__tests__/sim-fixtures'

const FIXTURES = await allFixtures()
const MODES: ('light' | 'deep')[] = ['light', 'deep']
const TYPES = [...RETRIEVAL_TYPES]

function tokensUsedOf(payload: ProbeCapturePayload, type: RetrievalType): number {
  const { tokens_used } = payload.funnels[type]
  if (tokens_used === null) throw new Error(`the ${type} funnel holds no tokens used`)
  return tokens_used
}

const faithfulnessView = (result: SimulationResult) =>
  perType((type): true | UnfaithfulReason => {
    const typed = result.types[type]
    return typed.faithful ? true : typed.reason
  })

const capturedValues = (row: CaptureCandidate): SimulatedValues => ({
  sim_blend: row.sim_blend,
  recency_factor: row.recency_factor,
  kw_boost_value: row.kw_boost_value,
  bypass_triggered: row.bypass_triggered,
  final_score: row.final_score,
  mmr_score: row.mmr_score,
  mmr_rank: row.mmr_rank,
  selected: row.selected,
  drop_reason: row.drop_reason,
})

const seatsOf = (ranked: RankedType): SimulatedSeat[] =>
  ranked.selected.map((r): SimulatedSeat => {
    const named = { target_id: r.id, display_name: r.displayName }
    return 'vector' in r
      ? { via: 'ranked', target_kind: r.kind, ...named }
      : { via: 'keyword', target_kind: r.kind, ...named }
  })

function expectAsRanked(
  sim: TypeSimulation,
  payload: ProbeCapturePayload,
  type: RetrievalType,
  ranked: RankedType,
): void {
  const { funnel } = ranked
  expect(sim.selection).toEqual(seatsOf(ranked))
  expect(sim.funnel).toEqual({
    pool_size: funnel.poolSize,
    pre_filtered_size: funnel.preFilteredSize,
    selected_count: funnel.selectedCount,
    tokens_used: funnel.tokensUsed,
    type_budget: funnel.typeBudget,
  })
  expect(sim.rows.map((r) => r.captured)).toEqual(payload.pools[type])
  const traceOf = new Map(ranked.traces.map((t) => [t.id, t]))
  for (const row of sim.rows) {
    const id = row.captured.target_id
    const t = traceOf.get(id)
    expect(row.simulated, id).toEqual({
      sim_blend: t?.simBlend,
      recency_factor: t?.recencyFactor,
      kw_boost_value: t?.kwBoostValue,
      bypass_triggered: t?.bypassTriggered,
      final_score: t?.finalScore,
      mmr_score: t?.mmrScore,
      mmr_rank: t?.mmrRank,
      selected: t?.selected,
      drop_reason: t?.dropReason,
    })
  }
}

const flagsOf = (sim: TypeSimulation) =>
  Object.fromEntries(
    sim.rows.map((r) => [
      r.captured.target_id,
      [r.selectionFlip, r.scoreMoved, r.dropReasonChanged, r.bypassChanged],
    ]),
  )

const deepFreeze = <T>(value: T): T => {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

const withRow = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  id: string,
  patch: Partial<CaptureCandidate>,
): ProbeCapturePayload => ({
  ...payload,
  pools: {
    ...payload.pools,
    [type]: payload.pools[type].map((r) => (r.target_id === id ? { ...r, ...patch } : r)),
  },
})

const withoutRow = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  id: string,
): ProbeCapturePayload => ({
  ...payload,
  pools: { ...payload.pools, [type]: payload.pools[type].filter((r) => r.target_id !== id) },
})

const thrownBy = (run: () => unknown): Error | undefined => {
  try {
    run()
  } catch (error) {
    return error as Error
  }
  return undefined
}

const withParams = (fixture: SimFixture, over: Partial<RankerParams>): RankerParams => ({
  ...fixture.inputs.params,
  ...over,
})

// The oracle ranked a row the capture cut before ranking.
const liftsTail = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  ranked: RankedType,
): boolean => {
  const tail = new Set(
    payload.pools[type].filter((r) => r.mmr_rank === null).map((r) => r.target_id),
  )
  return ranked.traces.some((t) => t.mmrRank !== null && tail.has(t.id))
}

// Every threshold inside one gap between stored MMR scores walks alike, so one per gap covers all.
const thresholdsOf = (payload: ProbeCapturePayload): number[] => {
  const scores = RETRIEVAL_TYPES.flatMap((type) =>
    payload.pools[type].flatMap((r) =>
      r.mmr_score === null ? [] : [Math.min(1, Math.max(0, r.mmr_score))],
    ),
  )
  const cuts = [...new Set([0, ...scores, 1])].sort((a, b) => a - b)
  const inside = cuts.slice(1).map((cut, i) => (cuts[i] + cut) / 2)
  return [...new Set([0, ...inside, 1])].filter(
    (threshold) => threshold !== payload.params.ranker.minScoreThreshold,
  )
}

describe.each(FIXTURES)('identity — $name', (fixture) => {
  describe.each(MODES)('%s capture', (mode) => {
    it.each(TYPES)('reproduces %s under an empty edit', (type) => {
      const payload = fixture[mode]
      const result = simulateCapture(payload, {})
      const sim = result.types[type]
      const production = oracleRank(fixture, type)

      expect(result.mode).toBe(mode)
      expect(sim.faithful).toBe(true)
      expect(sim.selection).toEqual(seatsOf(production))
      expect(sim.funnel).toEqual(payload.funnels[type])
      expect(sim.rows.map((r) => r.captured)).toEqual(payload.pools[type])
      for (const row of sim.rows) {
        const id = row.captured.target_id
        expect(row.simulated, id).toEqual(capturedValues(row.captured))
        expect(row.selectionFlip, id).toBeNull()
        expect([row.scoreMoved, row.dropReasonChanged, row.bypassChanged], id).toEqual([
          false,
          false,
          false,
        ])
      }
    })
  })
})

describe('an edit answers as the ranker does over the same pool', () => {
  type OracleEdit = (params: RankerParams) => { budget?: number; params?: RankerParams }
  type EditCase = [
    label: string,
    fixture: string,
    type: RetrievalType,
    modes: ('light' | 'deep')[],
    edit: SimulationEdit,
    oracle: OracleEdit,
  ]

  it.each<EditCase>([
    [
      'a raised budget',
      'pass-boost',
      'threads',
      MODES,
      { budgets: { threads: 100_000 } },
      () => ({ budget: 100_000 }),
    ],
    [
      'a budget raised over keyword seats',
      'pass-inject',
      'lore',
      MODES,
      { budgets: { lore: 100_000 } },
      () => ({ budget: 100_000 }),
    ],
    [
      'a budget cut under every row',
      'saturated',
      'happenings',
      MODES,
      { budgets: { happenings: 1 } },
      () => ({ budget: 1 }),
    ],
    [
      'minScoreThreshold',
      'two-trap',
      'happenings',
      MODES,
      { ranker: { minScoreThreshold: 0.04 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0.04 } }),
    ],
    [
      'one weight',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { weights: { action: 0.9 } } },
      (params) => ({ params: { ...params, weights: { ...params.weights, action: 0.9 } } }),
    ],
    [
      "one type's lambda",
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { lambda: { happenings: 0.3 } } },
      (params) => ({ params: { ...params, lambda: { ...params.lambda, happenings: 0.3 } } }),
    ],
    [
      "one type's pinBoost",
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { pinBoost: { happenings: 0.8 } } },
      (params) => ({ params: { ...params, pinBoost: { ...params.pinBoost, happenings: 0.8 } } }),
    ],
    [
      'lambdaDiv',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { lambdaDiv: 0.4 } },
      (params) => ({ params: { ...params, lambdaDiv: 0.4 } }),
    ],
    [
      'kwBoost',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { kwBoost: 0.4 } },
      (params) => ({ params: { ...params, kwBoost: 0.4 } }),
    ],
    [
      'tauRevive',
      'two-trap',
      'happenings',
      ['deep'],
      { ranker: { tauRevive: 0.99 } },
      (params) => ({ params: { ...params, tauRevive: 0.99 } }),
    ],
    [
      'chapterBoost',
      'chapter-boost',
      'happenings',
      ['deep'],
      { ranker: { chapterBoost: 2 } },
      (params) => ({ params: { ...params, chapterBoost: 2 } }),
    ],
    [
      'a budget of 0',
      'saturated',
      'happenings',
      MODES,
      { budgets: { happenings: 0 } },
      () => ({ budget: 0 }),
    ],
    [
      'a weight of 0',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { weights: { action: 0 } } },
      (params) => ({ params: { ...params, weights: { ...params.weights, action: 0 } } }),
    ],
    [
      'a lambda of 0',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { lambda: { happenings: 0 } } },
      (params) => ({ params: { ...params, lambda: { ...params.lambda, happenings: 0 } } }),
    ],
    [
      'a kwBoost of 0',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { kwBoost: 0 } },
      (params) => ({ params: { ...params, kwBoost: 0 } }),
    ],
    [
      'a tauRevive of 0',
      'saturated',
      'happenings',
      ['deep'],
      { ranker: { tauRevive: 0 } },
      (params) => ({ params: { ...params, tauRevive: 0 } }),
    ],
    [
      'a minScoreThreshold of 0',
      'two-trap',
      'happenings',
      MODES,
      { ranker: { minScoreThreshold: 0 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0 } }),
    ],
    [
      'the emitted queries weight',
      'unbypassed',
      'entities',
      ['deep'],
      { ranker: { weights: { direct: 0.9 } } },
      (params) => ({ params: { ...params, weights: { ...params.weights, direct: 0.9 } } }),
    ],
    [
      'the emitted queries weight',
      'unbypassed',
      'lore',
      ['deep'],
      { ranker: { weights: { direct: 0.9 } } },
      (params) => ({ params: { ...params, weights: { ...params.weights, direct: 0.9 } } }),
    ],
    [
      "one type's pinBoost",
      'unbypassed',
      'lore',
      ['deep'],
      { ranker: { pinBoost: { lore: 1 } } },
      (params) => ({ params: { ...params, pinBoost: { ...params.pinBoost, lore: 1 } } }),
    ],
    [
      "one type's lambda",
      'unbypassed',
      'entities',
      ['deep'],
      { ranker: { lambda: { entities: 0.3 } } },
      (params) => ({ params: { ...params, lambda: { ...params.lambda, entities: 0.3 } } }),
    ],
    [
      'kwBoost',
      'unbypassed',
      'entities',
      ['deep'],
      { ranker: { kwBoost: 0.4 } },
      (params) => ({ params: { ...params, kwBoost: 0.4 } }),
    ],
    [
      'kwBoost',
      'unbypassed',
      'lore',
      ['deep'],
      { ranker: { kwBoost: 0.4 } },
      (params) => ({ params: { ...params, kwBoost: 0.4 } }),
    ],
    [
      'a raised minScoreThreshold',
      'unbypassed',
      'entities',
      MODES,
      { ranker: { minScoreThreshold: 0.3 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0.3 } }),
    ],
    [
      'a raised minScoreThreshold',
      'unbypassed',
      'lore',
      MODES,
      { ranker: { minScoreThreshold: 0.3 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0.3 } }),
    ],
    [
      'a lowered minScoreThreshold',
      'unbypassed',
      'entities',
      MODES,
      { ranker: { minScoreThreshold: 0.02 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0.02 } }),
    ],
    [
      'a lowered minScoreThreshold',
      'unbypassed',
      'lore',
      MODES,
      { ranker: { minScoreThreshold: 0.02 } },
      (params) => ({ params: { ...params, minScoreThreshold: 0.02 } }),
    ],
  ])('%s, on %s %s', (_label, name, type, modes, edit, oracle) => {
    const fixture = fixtureNamed(FIXTURES, name)
    const ranked = oracleRank(fixture, type, oracle(fixture.inputs.params))

    // An edit the ranker ignores would pass against a simulator that ignores it too.
    expect(ranked.traces).not.toEqual(oracleRank(fixture, type).traces)
    for (const mode of modes) {
      const result = simulateCapture(fixture[mode], edit)
      expectAsRanked(result.types[type], fixture[mode], type, ranked)
    }
  })

  it.each(MODES)('undefined leaves keep every captured value of a %s capture', (mode) => {
    const fixture = fixtureNamed(FIXTURES, 'pass-inject')
    const everyType = {
      entities: undefined,
      lore: undefined,
      happenings: undefined,
      threads: undefined,
      chapters: undefined,
    }
    const result = simulateCapture(fixture[mode], {
      budgets: everyType,
      ranker: {
        weights: { action: undefined, digest: undefined, summary: undefined, direct: undefined },
        lambda: everyType,
        pinBoost: everyType,
        lambdaDiv: undefined,
        kwBoost: undefined,
        tauRevive: undefined,
        minScoreThreshold: undefined,
        chapterBoost: undefined,
      },
    })

    for (const type of TYPES) {
      expectAsRanked(result.types[type], fixture[mode], type, oracleRank(fixture, type))
    }
  })

  it('leaves a param the capture lacks missing, for the range check to refuse', () => {
    const { deep } = fixtureNamed(FIXTURES, 'saturated')
    const { direct: _, ...weights } = deep.params.ranker.weights
    const damaged = {
      ...deep,
      params: { ...deep.params, ranker: { ...deep.params.ranker, weights } },
    } as ProbeCapturePayload

    const run = () => simulateCapture(damaged, { ranker: { weights: { direct: 0.25 } } })
    expect(run).toThrow(/weights\.direct/)
    expect(run).toThrow(SimulationRefusedError)
  })
})

describe('a kwBoost edit over a capture taken at 0', () => {
  it('answers as the ranker does', async () => {
    const fixture = await kwOffFixture()
    expect(fixture.deep.pools.happenings.map((r) => r.kw_boost_value)).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0,
    ])
    const ranked = oracleRank(fixture, 'happenings', {
      params: withParams(fixture, { kwBoost: 0.4 }),
    })
    expect(seatsOf(ranked)).not.toEqual(seatsOf(oracleRank(fixture, 'happenings')))

    const result = simulateCapture(fixture.deep, { ranker: { kwBoost: 0.4 } })
    const sim = result.types['happenings']

    expectAsRanked(sim, fixture.deep, 'happenings', ranked)
    expect(sim.rows.map((r) => [r.captured.target_id, r.simulated.kw_boost_value])).toEqual([
      ['hp_0', 0.4],
      ['hp_1', 0],
      ['hp_2', 0.4],
      ['hp_3', 0],
      ['hp_4', 0.4],
      ['hp_5', 0],
      ['hp_6', 0],
      ['hp_7', 0.4],
    ])
  })
})

describe('two keyword rows seated in one type', () => {
  const fixture = fixtureNamed(FIXTURES, 'two-seats')
  const { lore } = fixture.inputs.budgets
  const SEATS = ['lo_seat_toll', 'lo_seat_ledger']

  describe.each(MODES)('on a %s capture', (mode) => {
    it.each([
      { label: 'the captured budget', budget: lore, seated: [...SEATS, 'lo_inventory'] },
      { label: 'a token less', budget: lore - 1, seated: [...SEATS, 'lo_marks', 'lo_courier'] },
    ])('charges both and lists them first, on $label', ({ budget, seated }) => {
      const ranked = oracleRank(fixture, 'lore', { budget })
      const reasonOf = new Map(ranked.traces.map((t) => [t.id, t.dropReason]))

      const sim = simulateCapture(fixture[mode], { budgets: { lore: budget } }).types['lore']

      expect(ranked.selected.map((r) => r.id)).toEqual(seated)
      expect(sim.selection.map((seat) => seat.target_id)).toEqual(seated)
      expect(sim.funnel.tokens_used).toBe(ranked.funnel.tokensUsed)
      expect(sim.rows.map((r) => r.simulated.drop_reason)).toEqual(
        sim.rows.map((r) => reasonOf.get(r.captured.target_id)),
      )
    })
  })
})

describe('mergeRankerParams', () => {
  type MergeCase = [
    leaf: string,
    fixture: string,
    modes: ('light' | 'deep')[],
    edit: NonNullable<SimulationEdit['ranker']>,
    merged: (captured: RankerParams) => RankerParams,
  ]
  // Each edit moves a row of its fixture, or the comparison below would hold for any merge.
  const CASES: MergeCase[] = [
    [
      'a weight',
      'saturated',
      ['deep'],
      { weights: { action: 0.9 } },
      (captured) => ({ ...captured, weights: { ...captured.weights, action: 0.9 } }),
    ],
    [
      'a decay',
      'saturated',
      ['deep'],
      { lambda: { happenings: 0.3 } },
      (captured) => ({ ...captured, lambda: { ...captured.lambda, happenings: 0.3 } }),
    ],
    [
      'a pin boost',
      'saturated',
      ['deep'],
      { pinBoost: { happenings: 0.8 } },
      (captured) => ({ ...captured, pinBoost: { ...captured.pinBoost, happenings: 0.8 } }),
    ],
    [
      'lambdaDiv',
      'saturated',
      ['deep'],
      { lambdaDiv: 0.4 },
      (captured) => ({ ...captured, lambdaDiv: 0.4 }),
    ],
    [
      'kwBoost',
      'saturated',
      ['deep'],
      { kwBoost: 0.4 },
      (captured) => ({ ...captured, kwBoost: 0.4 }),
    ],
    [
      'tauRevive',
      'two-trap',
      ['deep'],
      { tauRevive: 0.99 },
      (captured) => ({ ...captured, tauRevive: 0.99 }),
    ],
    [
      'minScoreThreshold',
      'two-trap',
      MODES,
      { minScoreThreshold: 0.04 },
      (captured) => ({ ...captured, minScoreThreshold: 0.04 }),
    ],
    [
      'chapterBoost',
      'chapter-boost',
      ['deep'],
      { chapterBoost: 2 },
      (captured) => ({ ...captured, chapterBoost: 2 }),
    ],
  ]

  const answerOf = (result: SimulationResult) =>
    TYPES.map((type) => {
      const { rows, selection, funnel } = result.types[type]
      return { type, rows, selection, funnel }
    })

  it.each(CASES)(
    'sets %s and leaves every other value as captured',
    (_leaf, name, _modes, edit, merged) => {
      const { ranker } = fixtureNamed(FIXTURES, name).deep.params
      const before = structuredClone(ranker)

      expect(mergeRankerParams(ranker, edit)).toEqual(merged(ranker))
      expect(merged(ranker)).not.toEqual(ranker)
      expect(ranker).toEqual(before)
    },
  )

  it('gives the captured values back with no edit', () => {
    const { ranker } = fixtureNamed(FIXTURES, 'saturated').deep.params
    expect(mergeRankerParams(ranker)).toEqual(ranker)
    expect(mergeRankerParams(ranker, {})).toEqual(ranker)
  })

  it.each(CASES)('gives the values an edit of %s runs under', (_leaf, name, modes, edit) => {
    for (const mode of modes) {
      const payload = fixtureNamed(FIXTURES, name)[mode]
      const ranker = mergeRankerParams(payload.params.ranker, edit)
      const rebased: ProbeCapturePayload = { ...payload, params: { ...payload.params, ranker } }

      const answer = answerOf(simulateCapture(payload, { ranker: edit }))

      expect(answerOf(simulateCapture(rebased, {}))).toEqual(answer)
      expect(answer).not.toEqual(answerOf(simulateCapture(payload, {})))
    }
  })
})

describe('a budget under its keyword seats', () => {
  const seatTokens = (payload: ProbeCapturePayload, type: RetrievalType): number =>
    payload.keyword_injections
      .filter((row) => row.seated && TYPE_OF_KIND[row.target_kind] === type)
      .reduce((sum, row) => sum + row.tokens_estimated, 0)

  describe.each(MODES)('on a %s capture', (mode) => {
    it.each([
      ['pass-inject', 'entities'],
      ['pass-inject', 'lore'],
      ['two-seats', 'lore'],
    ] as const)('reports what the seats of %s %s cost, over the budget', (name, type) => {
      const payload = fixtureNamed(FIXTURES, name)[mode]
      const spent = seatTokens(payload, type)
      expect(spent).toBeGreaterThan(1)

      const sim = simulateCapture(payload, { budgets: { [type]: 1 } }).types[type]

      expect(sim.funnel).toMatchObject({ tokens_used: spent, type_budget: 1 })
      expect(sim.selection.length).toBeGreaterThan(0)
      expect(sim.selection.map((seat) => seat.via)).not.toContain('ranked')
    })
  })
})

describe('the change flags', () => {
  it('names the rows a lowered threshold seats, with no score moved', () => {
    const { light } = fixtureNamed(FIXTURES, 'two-trap')
    const result = simulateCapture(light, { ranker: { minScoreThreshold: 0.04 } })

    expect(flagsOf(result.types['happenings'])).toEqual({
      tw_rebound: ['seated', false, true, false],
      tw_tail_a: ['seated', false, true, false],
      tw_bypassed: [null, false, false, false],
      tw_tail_b: [null, false, false, false],
    })
  })

  it('names the row that loses its seat with its bypass, and the score that moved with it', () => {
    const { deep } = fixtureNamed(FIXTURES, 'two-trap')
    const result = simulateCapture(deep, { ranker: { tauRevive: 0.99 } })

    expect(flagsOf(result.types['happenings'])).toEqual({
      tw_bypassed: ['dropped', true, true, true],
      tw_rebound: [null, true, false, false],
      tw_tail_a: [null, false, false, false],
      tw_tail_b: [null, false, false, false],
    })
  })

  it('marks a changed drop reason on a row that stays dropped', () => {
    const { light } = fixtureNamed(FIXTURES, 'saturated')
    const rows = simulateCapture(light, { budgets: { happenings: 1 } }).types[
      'happenings'
    ].rows.filter((r) => r.captured.drop_reason === 'over_budget')

    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.simulated.drop_reason).toBe('candidate_too_large')
      expect([row.selectionFlip, row.dropReasonChanged]).toEqual([null, true])
    }
  })

  it.each(['sim_blend', 'recency_factor', 'kw_boost_value', 'final_score', 'mmr_score'] as const)(
    'counts a move of %s alone, however small, as a moved score',
    (field) => {
      const { deep } = fixtureNamed(FIXTURES, 'saturated')
      const row = deep.pools.happenings.find((r) => r.target_id === 'hp_0')
      const nudged = withRow(deep, 'happenings', 'hp_0', {
        [field]: (row?.[field] ?? Number.NaN) + 1e-12,
      })
      const { rows } = simulateCapture(nudged, {}).types['happenings']

      expect(rows.filter((r) => r.scoreMoved).map((r) => r.captured.target_id)).toEqual(['hp_0'])
    },
  )
})

describe('simulateCapture is pure', () => {
  const EDITS: SimulationEdit[] = [
    {},
    { budgets: { happenings: 1, lore: 5_000 }, ranker: { minScoreThreshold: 0.3 } },
  ]

  it.each(FIXTURES)('leaves a deep-frozen $name payload as it was', (fixture) => {
    for (const mode of MODES) {
      for (const edit of EDITS) {
        const payload = deepFreeze(structuredClone(fixture[mode]))
        const before = structuredClone(payload)

        expect(() => simulateCapture(payload, edit)).not.toThrow()
        expect(payload).toEqual(before)
      }
    }
  })
})

type RankerEdit = NonNullable<SimulationEdit['ranker']>
type LiftCase = [label: string, ranker: RankerEdit, types: RetrievalType[]]

const TAILS = await tailsFixture()

describe('every value the panel offers, over five cut pools', () => {
  const fixture = TAILS
  const paramsUnder = (over: RankerEdit): RankerParams => {
    const { params } = fixture.inputs
    return {
      ...params,
      ...over,
      weights: { ...params.weights, ...over.weights },
      lambda: { ...params.lambda, ...over.lambda },
      pinBoost: { ...params.pinBoost, ...over.pinBoost },
    }
  }
  // Which types' tails each value lifts a row from.
  const LIFTING: LiftCase[] = [
    ['the action weight', { weights: { action: 1 } }, TYPES],
    ['the digest weight', { weights: { digest: 1 } }, TYPES],
    ['the summary weight', { weights: { summary: 1 } }, TYPES],
    ['the asked-for weight', { weights: { direct: 1 } }, TYPES],
    ['the keyword boost', { kwBoost: 0.6 }, ['entities', 'lore', 'happenings', 'chapters']],
    ['the entities decay', { lambda: { entities: 0 } }, ['entities']],
    ['the happenings decay', { lambda: { happenings: 0 } }, ['happenings']],
    ['the threads decay', { lambda: { threads: 0 } }, ['threads']],
    ['the revival similarity', { tauRevive: 0 }, ['entities', 'happenings', 'threads']],
    ['the lore priority boost', { pinBoost: { lore: 1 } }, ['lore']],
    ['the chapter boost', { chapterBoost: 2 }, ['happenings']],
  ]
  const OTHERS: [label: string, ranker: RankerEdit][] = [
    ['nothing else', {}],
    ['diversity', { lambdaDiv: 0.4 }],
    ['a keyword boost of 0', { kwBoost: 0 }],
    ['a weight of 0', { weights: { action: 0 } }],
  ]
  const EDITS = [...LIFTING.map(([label, ranker]) => [label, ranker] as const), ...OTHERS]
  const BUDGETS = [undefined, 45, 0]
  const THRESHOLDS = [undefined, 0.25, 1]

  const casesOf = (ranker: RankerEdit) =>
    BUDGETS.flatMap((budget) =>
      THRESHOLDS.map((minScoreThreshold) => ({
        budget,
        ranker: minScoreThreshold === undefined ? ranker : { ...ranker, minScoreThreshold },
      })),
    )

  it.each(LIFTING)('%s lifts a row the capture cut', (_label, ranker, types) => {
    const params = paramsUnder(ranker)
    expect(
      TYPES.filter((type) => liftsTail(fixture.deep, type, oracleRank(fixture, type, { params }))),
    ).toEqual(types)
  })

  it.each(TYPES)('lifts rows of %s into every result a ranked row can have', (type) => {
    const tail = new Set(
      fixture.deep.pools[type].filter((r) => r.mmr_rank === null).map((r) => r.target_id),
    )
    const reasons = EDITS.flatMap(([, ranker]) =>
      casesOf(ranker).flatMap(({ budget, ranker: over }) =>
        oracleRank(fixture, type, { budget, params: paramsUnder(over) })
          .traces.filter((t) => t.mmrRank !== null && tail.has(t.id))
          .map((t) => t.dropReason),
      ),
    )
    expect([...new Set(reasons)].sort()).toEqual([
      'below_threshold',
      'candidate_too_large',
      'not_dropped',
      'over_budget',
    ])
  })

  it.each(EDITS)('answers as the ranker does under %s', (_label, ranker) => {
    for (const { budget, ranker: over } of casesOf(ranker)) {
      const budgets = budget === undefined ? {} : perType(() => budget)
      const result = simulateCapture(fixture.deep, { budgets, ranker: over })
      for (const type of TYPES) {
        const ranked = oracleRank(fixture, type, { budget, params: paramsUnder(over) })
        expectAsRanked(result.types[type], fixture.deep, type, ranked)
      }
    }
  })
})

describe.each(MODES)('a %s capture whose ranked rows are corrupt', (mode) => {
  const payload = fixtureNamed(FIXTURES, 'pass-boost')[mode]
  const ranked = payload.pools.happenings.filter((r) => r.mmr_rank !== null)
  const last = ranked.length - 1
  const atRank = (rank: number): string => {
    const row = ranked.find((r) => r.mmr_rank === rank)
    if (row === undefined) throw new Error(`no happenings row at rank ${rank}`)
    return row.target_id
  }
  const trimmed = fixtureNamed(FIXTURES, 'pre-filtered')[mode]
  const unranked = trimmed.pools.happenings.find((r) => r.mmr_rank === null)?.target_id ?? ''
  const seatedTwice = fixtureNamed(FIXTURES, 'two-seats')[mode]
  const firstSeat = seatedTwice.keyword_injections[0].target_id

  it('walks the unedited capture', () => {
    expect(ranked.length).toBeGreaterThan(1)
    expect(unranked).not.toBe('')
    expect(() => simulateCapture(payload, {})).not.toThrow()
  })

  it('walks a ranked row that cost nothing', () => {
    const id = atRank(0)
    const free = withRow(payload, 'happenings', id, { tokens_estimated: 0 })

    const sim = simulateCapture(free, {}).types['happenings']

    expect(sim.selection.map((seat) => seat.target_id)).toContain(id)
  })

  it.each<[string, () => ProbeCapturePayload, RegExp]>([
    [
      'a repeated mmr_rank',
      () => withRow(payload, 'happenings', atRank(1), { mmr_rank: 0 }),
      /repeats mmr_rank 0/,
    ],
    [
      'a negative mmr_rank',
      () => withRow(payload, 'happenings', atRank(0), { mmr_rank: -1 }),
      new RegExp(`mmr_rank -1, outside 0\\.\\.${last}`),
    ],
    [
      'a fractional mmr_rank',
      () => withRow(payload, 'happenings', atRank(0), { mmr_rank: 0.5 }),
      new RegExp(`mmr_rank 0.5, outside 0\\.\\.${last}`),
    ],
    [
      'a gap in the ranks',
      () => withRow(payload, 'happenings', atRank(last), { mmr_rank: last + 1 }),
      new RegExp(`outside 0\\.\\.${last}`),
    ],
    [
      'a ranked row with no mmr_score',
      () => withRow(payload, 'happenings', atRank(0), { mmr_score: null }),
      /carries no mmr_score/,
    ],
    [
      'a ranked row whose mmr_score is absent',
      () => withRow(payload, 'happenings', atRank(0), { mmr_score: undefined }),
      /carries no mmr_score/,
    ],
    [
      'a ranked row with no tokens_estimated',
      () => withRow(payload, 'happenings', atRank(0), { tokens_estimated: null }),
      /carries no tokens_estimated/,
    ],
    [
      'a ranked row with negative tokens_estimated',
      () => withRow(payload, 'happenings', atRank(0), { tokens_estimated: -1 }),
      /carries tokens_estimated -1, not a finite non-negative cost/,
    ],
    [
      'a ranked row with infinite tokens_estimated',
      () => withRow(payload, 'happenings', atRank(0), { tokens_estimated: Infinity }),
      /carries tokens_estimated Infinity, not a finite non-negative cost/,
    ],
    [
      'a ranked row whose bypass_triggered is absent',
      () => withRow(payload, 'happenings', atRank(0), { bypass_triggered: undefined }),
      /carries no bypass_triggered/,
    ],
    [
      'a ranked row with no selected flag',
      () => withRow(payload, 'happenings', atRank(0), { selected: undefined }),
      new RegExp(`capture happenings row ${atRank(0)} carries no selected flag`),
    ],
    [
      'a ranked row whose selected flag is null',
      () => withRow(payload, 'happenings', atRank(0), { selected: null as unknown as boolean }),
      new RegExp(`capture happenings row ${atRank(0)} carries no selected flag`),
    ],
    [
      'a pre-filtered row with no selected flag',
      () => withRow(trimmed, 'happenings', unranked, { selected: undefined }),
      new RegExp(`capture happenings row ${unranked} carries no selected flag`),
    ],
    [
      'a last ranked row that lost both its mmr_rank and its tokens_estimated',
      () =>
        withRow(payload, 'happenings', atRank(last), { mmr_rank: null, tokens_estimated: null }),
      new RegExp(`capture happenings ranks ${last} rows, but its funnel kept ${last + 1}`),
    ],
    [
      'a ranked row missing from the pool',
      () => withoutRow(payload, 'happenings', atRank(last)),
      new RegExp(`capture happenings ranks ${last} rows, but its funnel kept ${last + 1}`),
    ],
    [
      'a pre-filtered row missing from the pool',
      () => withoutRow(trimmed, 'happenings', unranked),
      /^Error: capture happenings holds 7 rows, but its funnel counted 8$/,
    ],
    [
      'a pre-filtered row held twice',
      () => ({
        ...trimmed,
        pools: {
          ...trimmed.pools,
          happenings: trimmed.pools.happenings.flatMap((r) =>
            r.target_id === unranked ? [r, r] : [r],
          ),
        },
      }),
      /^Error: capture happenings holds 9 rows, but its funnel counted 8$/,
    ],
    // A light capture holds no cost for a cut row, and a deep one can't be replayed without it.
    [
      'a pre-filtered row whose tokens_estimated is at odds with its mode',
      () =>
        withRow(trimmed, 'happenings', unranked, {
          tokens_estimated: mode === 'light' ? 0 : null,
        }),
      new RegExp(
        `^Error: capture happenings row ${unranked} is pre-filtered but carries ${
          mode === 'light' ? 'tokens_estimated 0' : 'no tokens_estimated'
        }$`,
      ),
    ],
    [
      'two rows under one target_id',
      () => withRow(payload, 'happenings', atRank(1), { target_id: atRank(0) }),
      new RegExp(`^Error: capture happenings holds ${atRank(0)} twice$`),
    ],
    [
      'two keyword seats of one row',
      () => ({
        ...seatedTwice,
        keyword_injections: seatedTwice.keyword_injections.map((i) => ({
          ...i,
          target_id: seatedTwice.keyword_injections[0].target_id,
        })),
      }),
      new RegExp(`^Error: capture lore holds ${firstSeat} twice$`),
    ],
    [
      'a keyword seat still in its pool',
      () =>
        withRow(seatedTwice, 'lore', seatedTwice.pools.lore[0].target_id, { target_id: firstSeat }),
      new RegExp(`^Error: capture lore holds ${firstSeat} twice$`),
    ],
  ])('throws a plain Error on %s', (_label, corrupt, message) => {
    const thrown = thrownBy(() => simulateCapture(corrupt(), {}))

    expect(String(thrown)).toMatch(message)
    expect(thrown?.constructor).toBe(Error)
  })

  it('reports a corrupt chapters pool before any other', () => {
    const corrupt = RETRIEVAL_TYPES.reduce((damaged, type) => {
      const first = damaged.pools[type].find((r) => r.mmr_rank === 0)
      return withRow(damaged, type, first?.target_id ?? '', { mmr_score: null })
    }, payload)

    expect(() => simulateCapture(corrupt, {})).toThrow(/^capture chapters row/)
  })
})

// A replay boosts by the flag alone, so with nothing edited such a row would show another score.
describe('a deep capture whose keyword flag and boost disagree', () => {
  it.each(FIXTURES)('throws a plain Error naming the row, in $name', ({ deep }) => {
    const { kwBoost } = deep.params.ranker
    const rows = RETRIEVAL_TYPES.flatMap((type) => deep.pools[type].map((row) => ({ type, row })))
    expect(rows.length).toBeGreaterThan(0)
    for (const { type, row } of rows) {
      const flipped = { keyword_hit: !row.keyword_hit }
      const thrown = thrownBy(() =>
        simulateCapture(withRow(deep, type, row.target_id, flipped), {}),
      )
      if (kwBoost === 0) expect(thrown).toBeUndefined()
      else
        expect(String(thrown)).toBe(
          `Error: capture ${type} row ${row.target_id} has a keyword_hit its kw_boost_value contradicts`,
        )
    }
  })
})

// The blend skips a null, so a row that lost one similarity would re-rank to a plausible place.
describe('a deep capture whose row lost a similarity the capture has', () => {
  const lossesOf = ({ deep }: SimFixture) =>
    RETRIEVAL_TYPES.flatMap((type) =>
      deep.pools[type].flatMap((row) =>
        row.sims.flatMap((sim, query) => (sim === null ? [] : [{ type, row, query }])),
      ),
    )
  const nulled = (row: CaptureCandidate, query: number) =>
    row.sims.map((sim, i) => (i === query ? null : sim))
  const lacks = (type: RetrievalType, row: CaptureCandidate, query: number) =>
    `capture ${type} row ${row.target_id} lacks a similarity the capture has for query ${query}`

  it.each(FIXTURES)('throws a plain Error naming the row, in $name', (fixture) => {
    const losses = lossesOf(fixture)
    expect(losses.length).toBeGreaterThan(0)
    for (const { type, row, query } of losses) {
      const sims = nulled(row, query)
      const thrown = thrownBy(() =>
        simulateCapture(withRow(fixture.deep, type, row.target_id, { sims }), {}),
      )
      expect(String(thrown)).toBe(`Error: ${lacks(type, row, query)}`)
      expect(thrown?.constructor).toBe(Error)
    }
  })

  it.each(['pass-boost', 'pass-inject', 'pre-filtered', 'chapter-boost'])(
    'throws on a pool that lost a whole query, in %s',
    (name) => {
      const { deep } = fixtureNamed(FIXTURES, name)
      const losses = RETRIEVAL_TYPES.flatMap((type) => {
        const first = deep.pools[type][0]
        if (first === undefined) return []
        return first.sims.flatMap((sim, query) => (sim === null ? [] : [{ type, first, query }]))
      })
      expect(losses.length).toBeGreaterThan(0)
      for (const { type, first, query } of losses) {
        const pool = deep.pools[type].map((row) => ({ ...row, sims: nulled(row, query) }))
        const lost = { ...deep, pools: { ...deep.pools, [type]: pool } }
        expect(() => simulateCapture(lost, {})).toThrow(lacks(type, first, query))
      }
    },
  )

  // One chapter or one thread is what a young story has.
  it('names the only row of its pool', () => {
    const { deep } = fixtureNamed(FIXTURES, 'pass-boost')
    const only = deep.pools.threads.find((row) => row.mmr_rank === 0)!
    const young = {
      ...deep,
      pools: { ...deep.pools, threads: [only] },
      funnels: {
        ...deep.funnels,
        threads: { ...deep.funnels.threads, pool_size: 1, pre_filtered_size: 1 },
      },
    }
    expect(() => simulateCapture(young, {})).not.toThrow()

    const lost = withRow(young, 'threads', only.target_id, { sims: nulled(only, 0) })
    expect(() => simulateCapture(lost, {})).toThrow(lacks('threads', only, 0))
  })

  it('holds every pool to a query one row has a value for', () => {
    const { deep } = fixtureNamed(FIXTURES, 'pass-boost')
    const query = deep.queries.findIndex((q) => q.text === '')
    const [chapter] = deep.pools.chapters
    const [, happening] = deep.pools.happenings
    expect([chapter.sims[query], happening.sims[query]]).toEqual([null, null])
    const sims = happening.sims.map((sim, i) => (i === query ? 0.5 : sim))

    expect(() =>
      simulateCapture(withRow(deep, 'happenings', happening.target_id, { sims }), {}),
    ).toThrow(lacks('chapters', chapter, query))
  })
})

const refusalOf = (run: () => unknown): SimulationRefusal => {
  try {
    run()
  } catch (error) {
    if (error instanceof SimulationRefusedError) return error.refusal
    throw error
  }
  throw new Error('expected the simulation to be refused')
}

type LeafEdit = [field: string, edit: (ranker: RankerParams) => SimulationEdit]

// Each edit is built from the captured value it replaces, so none can equal it and read as no edit.
const LIGHT_REFUSED_EDITS: LeafEdit[] = [
  ...(['action', 'digest', 'summary', 'direct'] as const).map(
    (key): LeafEdit => [
      `ranker.weights.${key}`,
      (r) => ({ ranker: { weights: { [key]: r.weights[key] + 0.05 } } }),
    ],
  ),
  ...RETRIEVAL_TYPES.map(
    (type): LeafEdit => [
      `ranker.lambda.${type}`,
      (r) => ({ ranker: { lambda: { [type]: r.lambda[type] + 0.01 } } }),
    ],
  ),
  ...RETRIEVAL_TYPES.map(
    (type): LeafEdit => [
      `ranker.pinBoost.${type}`,
      (r) => ({ ranker: { pinBoost: { [type]: r.pinBoost[type] + 0.1 } } }),
    ],
  ),
  ['ranker.lambdaDiv', (r) => ({ ranker: { lambdaDiv: r.lambdaDiv / 2 } })],
  ['ranker.kwBoost', (r) => ({ ranker: { kwBoost: r.kwBoost + 0.2 } })],
  ['ranker.tauRevive', (r) => ({ ranker: { tauRevive: r.tauRevive / 2 } })],
  ['ranker.chapterBoost', (r) => ({ ranker: { chapterBoost: r.chapterBoost + 0.2 } })],
]

type BadEdit = [label: string, field: string, edit: SimulationEdit]

const OUT_OF_RANGE: BadEdit[] = [
  [
    'a minScoreThreshold of 1.5',
    'ranker.minScoreThreshold',
    { ranker: { minScoreThreshold: 1.5 } },
  ],
  ['a budget of -1', 'retrievalBudgets.entities', { budgets: { entities: -1 } }],
  [
    'an infinite budget',
    'retrievalBudgets.threads',
    { budgets: { threads: Number.POSITIVE_INFINITY } },
  ],
  ['a lambdaDiv of 0', 'ranker.lambdaDiv', { ranker: { lambdaDiv: 0 } }],
  ['a chapterBoost of 0', 'ranker.chapterBoost', { ranker: { chapterBoost: 0 } }],
  ['a chapterBoost under 1', 'ranker.chapterBoost', { ranker: { chapterBoost: 0.5 } }],
  ['a negative lambda', 'ranker.lambda.happenings', { ranker: { lambda: { happenings: -0.1 } } }],
  ...RETRIEVAL_TYPES.map(
    (type): BadEdit => [
      `a NaN ${type} budget`,
      `retrievalBudgets.${type}`,
      { budgets: { [type]: Number.NaN } },
    ],
  ),
  ...(['action', 'digest', 'summary', 'direct'] as const).map(
    (key): BadEdit => [
      `a NaN ${key} weight`,
      `ranker.weights.${key}`,
      { ranker: { weights: { [key]: Number.NaN } } },
    ],
  ),
  ...RETRIEVAL_TYPES.map(
    (type): BadEdit => [
      `a NaN ${type} lambda`,
      `ranker.lambda.${type}`,
      { ranker: { lambda: { [type]: Number.NaN } } },
    ],
  ),
  ...RETRIEVAL_TYPES.map(
    (type): BadEdit => [
      `a NaN ${type} pinBoost`,
      `ranker.pinBoost.${type}`,
      { ranker: { pinBoost: { [type]: Number.NaN } } },
    ],
  ),
  ...(['lambdaDiv', 'kwBoost', 'tauRevive', 'minScoreThreshold', 'chapterBoost'] as const).map(
    (key): BadEdit => [`a NaN ${key}`, `ranker.${key}`, { ranker: { [key]: Number.NaN } }],
  ),
]

const withRanker = (
  payload: ProbeCapturePayload,
  patch: Partial<RankerParams>,
): ProbeCapturePayload => ({
  ...payload,
  params: { ...payload.params, ranker: { ...payload.params.ranker, ...patch } },
})

const withBudget = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  budget: number | null,
): ProbeCapturePayload => ({
  ...payload,
  params: {
    ...payload.params,
    retrievalBudgets: { ...payload.params.retrievalBudgets, [type]: budget as number },
  },
})

const withoutThreshold = (payload: ProbeCapturePayload): ProbeCapturePayload => ({
  ...payload,
  params: { ...payload.params, ranker: without(payload.params.ranker, 'minScoreThreshold') },
})

const withoutBudget = (payload: ProbeCapturePayload, type: RetrievalType): ProbeCapturePayload => ({
  ...payload,
  params: { ...payload.params, retrievalBudgets: without(payload.params.retrievalBudgets, type) },
})

// Of the params, decodeCapture range-checks the ranker's but not the budgets' values: a stored
// capture can bring in a broken budget, but a broken threshold only if damaged after decode.
const BROKEN_CAPTURES: [
  label: string,
  field: string,
  damage: (payload: ProbeCapturePayload) => ProbeCapturePayload,
  repair: SimulationEdit,
][] = [
  [
    'no minScoreThreshold',
    'ranker.minScoreThreshold',
    withoutThreshold,
    { ranker: { minScoreThreshold: 0.2 } },
  ],
  [
    'a NaN minScoreThreshold',
    'ranker.minScoreThreshold',
    (p) => withRanker(p, { minScoreThreshold: Number.NaN }),
    { ranker: { minScoreThreshold: 0.2 } },
  ],
  [
    'a null minScoreThreshold',
    'ranker.minScoreThreshold',
    (p) => withRanker(p, { minScoreThreshold: null as unknown as number }),
    { ranker: { minScoreThreshold: 0.2 } },
  ],
  [
    'a null lore budget',
    'retrievalBudgets.lore',
    (p) => withBudget(p, 'lore', null),
    { budgets: { lore: 500 } },
  ],
  [
    'a NaN lore budget',
    'retrievalBudgets.lore',
    (p) => withBudget(p, 'lore', Number.NaN),
    { budgets: { lore: 500 } },
  ],
]

describe('simulateCapture — refusals', () => {
  const fixture = fixtureNamed(FIXTURES, 'pass-boost')

  const failed = (
    payload: ProbeCapturePayload,
    reason: NonNullable<ProbeCapturePayload['failure_reason']> = 'call',
  ): ProbeCapturePayload => ({
    ...payload,
    failure_reason: reason,
    failure_stage: 'query_embed',
    failure_detail: 'embed timed out after 300000ms',
  })

  describe.each(MODES)('on a %s capture', (mode) => {
    it.each(['init', 'call', 'unexpected'] as const)(
      'refuses a capture that failed with %s, even with no edit',
      (reason) => {
        const run = () => simulateCapture(failed(fixture[mode], reason), {})
        expect(run).toThrow(SimulationRefusedError)
        expect(run).toThrow(`a failed capture (${reason}) cannot be simulated`)
        expect(refusalOf(run)).toEqual({ reason: 'failed-capture' })
      },
    )

    it('refuses a failed capture before reading its params', () => {
      const { retrievalBudgets: _, ...params } = fixture[mode].params
      const unreadable = { ...fixture[mode], params } as ProbeCapturePayload
      expect(refusalOf(() => simulateCapture(failed(unreadable), {}))).toEqual({
        reason: 'failed-capture',
      })
    })

    it('refuses a failed capture before an out-of-range edit', () => {
      const run = () =>
        simulateCapture(failed(fixture[mode]), { ranker: { minScoreThreshold: 1.5 } })
      expect(refusalOf(run)).toEqual({ reason: 'failed-capture' })
    })

    it.each(OUT_OF_RANGE)('refuses %s as out-of-range', (_label, field, edit) => {
      const run = () => simulateCapture(fixture[mode], edit)
      expect(run).toThrow(SimulationRefusedError)
      expect(refusalOf(run)).toEqual({ reason: 'out-of-range', field })
    })

    it.each(BROKEN_CAPTURES)(
      'refuses a capture holding %s under an empty edit',
      (_label, field, damage) => {
        const run = () => simulateCapture(damage(fixture[mode]), {})
        expect(run).toThrow(SimulationRefusedError)
        expect(refusalOf(run)).toEqual({ reason: 'out-of-range', field })
      },
    )

    it.each(BROKEN_CAPTURES)(
      'simulates a capture holding %s once the edit supplies the value',
      (_label, _field, damage, repair) => {
        expect(() => simulateCapture(damage(fixture[mode]), repair)).not.toThrow()
      },
    )

    it('refuses a capture holding no lore budget under an empty edit', () => {
      const run = () => simulateCapture(withoutBudget(fixture[mode], 'lore'), {})
      expect(run).toThrow(SimulationRefusedError)
      expect(refusalOf(run)).toEqual({ reason: 'out-of-range', field: 'retrievalBudgets.lore' })
    })

    // The merge walks the captured record's keys, so an edit can't add one the capture lacks.
    it('still refuses a capture holding no lore budget when the edit supplies one', () => {
      const run = () =>
        simulateCapture(withoutBudget(fixture[mode], 'lore'), { budgets: { lore: 500 } })
      expect(run).toThrow(SimulationRefusedError)
      expect(refusalOf(run)).toEqual({ reason: 'out-of-range', field: 'retrievalBudgets.lore' })
    })

    // Over injections: a restated budget read as an edit would mark their types.
    it('reads a value equal to the captured one as no edit', () => {
      const payload = fixtureNamed(FIXTURES, 'pass-inject')[mode]
      const { ranker, retrievalBudgets } = payload.params
      const restated: SimulationEdit = {
        budgets: { ...retrievalBudgets },
        ranker: {
          weights: { ...ranker.weights },
          lambda: { ...ranker.lambda },
          pinBoost: { ...ranker.pinBoost },
          lambdaDiv: ranker.lambdaDiv,
          kwBoost: ranker.kwBoost,
          tauRevive: ranker.tauRevive,
          minScoreThreshold: ranker.minScoreThreshold,
          chapterBoost: ranker.chapterBoost,
        },
      }
      expect(payload.keyword_injections).not.toEqual([])
      expect(simulateCapture(payload, restated)).toEqual(simulateCapture(payload, {}))
    })

    it('reads an explicitly undefined leaf as no edit', () => {
      const cleared: SimulationEdit = {
        budgets: { lore: undefined },
        ranker: {
          weights: { action: undefined },
          kwBoost: undefined,
          minScoreThreshold: undefined,
        },
      }
      expect(simulateCapture(fixture[mode], cleared)).toEqual(simulateCapture(fixture[mode], {}))
    })
  })

  it.each(LIGHT_REFUSED_EDITS)('refuses a light capture edit of %s', (field, edit) => {
    const run = () => simulateCapture(fixture.light, edit(fixture.light.params.ranker))
    expect(run).toThrow(SimulationRefusedError)
    expect(refusalOf(run)).toEqual({ reason: 'light-capture-edit', field })
  })

  it.each(LIGHT_REFUSED_EDITS)('simulates a deep capture edit of %s', (_field, edit) => {
    expect(() => simulateCapture(fixture.deep, edit(fixture.deep.params.ranker))).not.toThrow()
  })

  it('names the error and says why a value or a light edit is refused', () => {
    const { kwBoost } = fixture.light.params.ranker
    const range = () => simulateCapture(fixture.light, { ranker: { minScoreThreshold: 1.5 } })
    const budget = () => simulateCapture(fixture.light, { budgets: { lore: -1 } })
    const light = () => simulateCapture(fixture.light, { ranker: { kwBoost: kwBoost + 0.2 } })

    expect(thrownBy(range)?.name).toBe('SimulationRefusedError')
    expect(range).toThrow('ranker param minScoreThreshold must be within [0, 1], got 1.5')
    expect(budget).toThrow('budget lore must be a finite non-negative number, got -1')
    expect(light).toThrow(
      'ranker.kwBoost needs a deep capture: a light one stores no vectors for MMR to re-rank with',
    )
  })

  it('checks the range before the light capture rule', () => {
    const { weights } = fixture.light.params.ranker
    const action = weights.action + 0.05
    const badRanker = () =>
      simulateCapture(fixture.light, {
        ranker: { weights: { action }, minScoreThreshold: 1.5 },
      })
    const badBudget = () =>
      simulateCapture(fixture.light, {
        budgets: { lore: -1 },
        ranker: { weights: { action } },
      })

    expect(refusalOf(badRanker)).toEqual({
      reason: 'out-of-range',
      field: 'ranker.minScoreThreshold',
    })
    expect(refusalOf(badBudget)).toEqual({
      reason: 'out-of-range',
      field: 'retrievalBudgets.lore',
    })
  })

  it('reports a bad ranker value before a bad budget', () => {
    const run = () =>
      simulateCapture(fixture.deep, {
        budgets: { chapters: -1 },
        ranker: { minScoreThreshold: 1.5 },
      })
    expect(refusalOf(run)).toEqual({ reason: 'out-of-range', field: 'ranker.minScoreThreshold' })
  })

  it('refuses a failed capture before reading its rows', () => {
    const { light } = fixture
    const first = light.pools.chapters.find((r) => r.mmr_rank === 0)
    const unreadable = withRow(light, 'chapters', first?.target_id ?? '', { mmr_score: null })

    expect(() => simulateCapture(unreadable, {})).toThrow(/carries no mmr_score/)
    expect(refusalOf(() => simulateCapture(failed(unreadable), {}))).toEqual({
      reason: 'failed-capture',
    })
  })

  it('lets an error that is not a range error through', () => {
    const fault = new TypeError('not a range error')
    const { typeOverhead } = fixture.light.params.ranker
    const broken = withRanker(fixture.light, {
      typeOverhead: Object.defineProperty({ ...typeOverhead }, 'lore', {
        get: () => {
          throw fault
        },
      }),
    })

    expect(thrownBy(() => simulateCapture(broken, {}))).toBe(fault)
  })

  it('simulates a light capture edit of budgets and minScoreThreshold', () => {
    const { ranker, retrievalBudgets } = fixture.light.params
    const edit: SimulationEdit = {
      budgets: { entities: retrievalBudgets.entities + 50 },
      ranker: { minScoreThreshold: ranker.minScoreThreshold + 0.05 },
    }
    expect(() => simulateCapture(fixture.light, edit)).not.toThrow()
  })

  it('refuses a forbidden leaf edited beside the allowed ones', () => {
    const { ranker, retrievalBudgets } = fixture.light.params
    const run = () =>
      simulateCapture(fixture.light, {
        budgets: { entities: retrievalBudgets.entities + 50 },
        ranker: {
          minScoreThreshold: ranker.minScoreThreshold + 0.05,
          kwBoost: ranker.kwBoost + 0.2,
        },
      })
    expect(refusalOf(run)).toEqual({ reason: 'light-capture-edit', field: 'ranker.kwBoost' })
  })
})

describe('an edited budget answers as the ranker does', () => {
  const pass = fixtureNamed(FIXTURES, 'pass-boost')
  const uninjected = FIXTURES.filter((f) => f.light.keyword_injections.length === 0)

  type BudgetOf = (payload: ProbeCapturePayload, type: RetrievalType) => number
  const BUDGETS: [label: string, budgetOf: BudgetOf][] = [
    // One token short of what the type spent, so its last seat no longer fits.
    ['a lower budget', (payload, type) => Math.max(0, tokensUsedOf(payload, type) - 1)],
    // Room for the largest row the budget cut, so a row it cut now fits.
    [
      'a higher budget',
      (payload, type) =>
        payload.params.retrievalBudgets[type] +
        Math.max(
          1,
          ...payload.pools[type]
            .filter((r) => r.drop_reason === 'over_budget')
            .map((r) => r.tokens_estimated ?? 0),
        ),
    ],
  ]

  describe.each(BUDGETS)('%s', (_label, budgetOf) => {
    it.each(TYPES)('moves the whole pass selection of %s', (type) => {
      expect(uninjected).toContain(pass)
      const edited = oracleRank(pass, type, { budget: budgetOf(pass.light, type) })
      expect(seatsOf(edited)).not.toEqual(seatsOf(oracleRank(pass, type)))
    })

    describe.each(uninjected)('over $name', (fixture) => {
      describe.each(MODES)('on a %s capture', (mode) => {
        it.each(TYPES)('of %s, leaving the other types as captured', (type) => {
          const payload = fixture[mode]
          const budget = budgetOf(payload, type)
          const result = simulateCapture(payload, { budgets: { [type]: budget } })
          for (const other of TYPES) {
            const ranked = oracleRank(fixture, other, other === type ? { budget } : {})
            expectAsRanked(result.types[other], payload, other, ranked)
          }
        })
      })
    })
  })
})

describe('an edited threshold answers as the ranker does', () => {
  describe.each(FIXTURES)('over $name', (fixture) => {
    it.each(MODES)('at every threshold, on a %s capture', (mode) => {
      for (const minScoreThreshold of thresholdsOf(fixture.light)) {
        const result = simulateCapture(fixture[mode], { ranker: { minScoreThreshold } })
        const params = withParams(fixture, { minScoreThreshold })
        for (const type of TYPES) {
          const ranked = oracleRank(fixture, type, { params })
          expectAsRanked(result.types[type], fixture[mode], type, ranked)
        }
      }
    })
  })

  // Every row two-trap's bypassed row arms the latch for is already dropped, so raising the
  // threshold moves nothing there.
  it.each([
    ['a lowered one', 'two-trap', (t: number, captured: number) => t < captured],
    ['a raised one', 'chapter-boost', (t: number, captured: number) => t > captured],
  ])('%s moves the happenings selection of %s', (_label, name, onSide) => {
    const fixture = fixtureNamed(FIXTURES, name)
    const { minScoreThreshold: captured } = fixture.light.params.ranker
    const before = seatsOf(oracleRank(fixture, 'happenings'))
    const moved = thresholdsOf(fixture.light)
      .filter((t) => onSide(t, captured))
      .map((t) =>
        seatsOf(
          oracleRank(fixture, 'happenings', {
            params: withParams(fixture, { minScoreThreshold: t }),
          }),
        ),
      )
      .filter((seats) => seats.length !== before.length)
    expect(moved).not.toHaveLength(0)
  })
})

describe('an edited deep param answers as the ranker does', () => {
  describe.each<[label: string, over: Partial<RankerParams>]>([
    ['weights', { weights: { action: 0.6, digest: 0.1, summary: 0.1, direct: 0.2 } }],
    ['lambdaDiv', { lambdaDiv: 0.4 }],
  ])('%s', (_label, over) => {
    it.each(TYPES)('moves the whole pass scores of %s', (type) => {
      const pass = fixtureNamed(FIXTURES, 'pass-boost')
      const { traces } = oracleRank(pass, type, { params: withParams(pass, over) })
      expect(traces).not.toEqual(oracleRank(pass, type).traces)
    })

    it.each(FIXTURES)('over $name', (fixture) => {
      const result = simulateCapture(fixture.deep, { ranker: over })
      const params = withParams(fixture, over)
      for (const type of TYPES) {
        const ranked = oracleRank(fixture, type, { params })
        expectAsRanked(result.types[type], fixture.deep, type, ranked)
      }
    })
  })
})

describe('a row lifted out of the pre-filtered tail', () => {
  const fixture = fixtureNamed(FIXTURES, 'pre-filtered')
  const { deep } = fixture
  const PROMOTING: Partial<RankerParams> = { kwBoost: 0.6 }
  const PROMOTING_AND_THREADS: Partial<RankerParams> = {
    ...PROMOTING,
    lambda: { ...fixture.inputs.params.lambda, threads: 0.5 },
  }

  it('comes with threads the wider edit moves', () => {
    const { traces } = oracleRank(fixture, 'threads', {
      params: withParams(fixture, PROMOTING_AND_THREADS),
    })
    expect(traces).not.toEqual(oracleRank(fixture, 'threads').traces)
  })

  it.each<[label: string, over: Partial<RankerParams>]>([
    ['the promoting edit alone', PROMOTING],
    ['an edit that moves threads as well', PROMOTING_AND_THREADS],
  ])('is ranked as the ranker ranks it, and so is every other row, under %s', (_label, over) => {
    const params = withParams(fixture, over)
    const ranked = (type: RetrievalType) => oracleRank(fixture, type, { params })
    expect(liftsTail(deep, 'happenings', ranked('happenings'))).toBe(true)

    const result = simulateCapture(deep, { ranker: over })

    for (const type of TYPES) expectAsRanked(result.types[type], deep, type, ranked(type))
  })

  describe.each<[label: string, edit: SimulationEdit]>([
    ['an empty edit', {}],
    ['the promoting edit', { ranker: PROMOTING }],
  ])('is not what a corrupt row is taken for, under %s', (_label, edit) => {
    const rankedIds = deep.pools.happenings
      .filter((r) => r.mmr_rank !== null)
      .map((r) => r.target_id)

    it.each([
      ['a null', null],
      ['a missing', undefined],
    ])('%s tokens_estimated on a ranked row', (_label, tokens) => {
      expect(rankedIds).toHaveLength(4)
      for (const id of rankedIds) {
        const corrupt = withRow(deep, 'happenings', id, { tokens_estimated: tokens })
        const thrown = thrownBy(() => simulateCapture(corrupt, edit))
        expect(String(thrown)).toBe(
          `Error: capture happenings row ${id} is ranked but carries no tokens_estimated`,
        )
        expect(thrown?.constructor).toBe(Error)
      }
    })

    it.each([
      ['a null', null, 'is pre-filtered but carries no tokens_estimated'],
      ['a missing', undefined, 'is pre-filtered but carries no tokens_estimated'],
      ['a negative', -500, 'carries tokens_estimated -500, not a finite non-negative cost'],
    ])('%s tokens_estimated on a pre-filtered row', (_label, tokens, fault) => {
      const tail = deep.pools.happenings.filter((r) => r.mmr_rank === null).map((r) => r.target_id)
      expect(tail).toHaveLength(4)
      for (const id of tail) {
        const corrupt = withRow(deep, 'happenings', id, { tokens_estimated: tokens })
        const thrown = thrownBy(() => simulateCapture(corrupt, edit))
        expect(String(thrown)).toBe(`Error: capture happenings row ${id} ${fault}`)
        expect(thrown?.constructor).toBe(Error)
      }
    })

    it.each(['vector', 'common_knowledge'] as const)('a row with no %s', (field) => {
      const corrupt = withRow(deep, 'happenings', 'hp_0', { [field]: undefined })
      const thrown = thrownBy(() => simulateCapture(corrupt, edit))
      expect(String(thrown)).toBe(`Error: capture row hp_0 carries no ${field}`)
      expect(thrown?.constructor).toBe(Error)
    })
  })
})

const [LIFT, LATCH] = await Promise.all([liftFixture(), latchFixture()])

describe('a lifted row on either side of the minimum', () => {
  const happeningsUnder = (fixture: SimFixture, over: Partial<RankerParams>) => {
    const params = withParams(fixture, over)
    const ranked = oracleRank(fixture, 'happenings', { params })
    const result = simulateCapture(fixture.deep, { ranker: over })
    return { result, ranked, traceOf: (id: string) => ranked.traces.find((t) => t.id === id) }
  }
  const lambdaOf = (happenings: number) => ({
    lambda: { ...LIFT.inputs.params.lambda, happenings },
  })
  // hap_hit passes the last kept row and still falls under the minimum of 0.15.
  const UNDER: Partial<RankerParams> = { kwBoost: 0.12 }

  it('starts from captures that hold the text and cost of the rows an edit lifts', () => {
    const cutOf = ({ deep }: SimFixture) =>
      deep.pools.happenings
        .filter((r) => r.mmr_rank === null)
        .map((r) => [r.target_id, r.display_text, r.tokens_estimated])
    const text = 'The guild wrote it down and nobody asked again.'
    expect(cutOf(LIFT)).toEqual([
      ['hap_hit', text, 15],
      ['hap_hit_low', text, 15],
      ['hap_old', text, 15],
    ])
    expect(cutOf(LATCH)).toEqual([['hap_behind', text, 15]])
  })

  it('answers a type whose lifted row falls under the minimum', () => {
    const { result, ranked } = happeningsUnder(LIFT, UNDER)
    const sim = result.types['happenings']

    expectAsRanked(sim, LIFT.deep, 'happenings', ranked)
    expect(sim.faithful).toBe(true)
    expect(sim.rows.find((r) => r.captured.target_id === 'hap_hit')).toMatchObject({
      captured: { mmr_rank: null, tokens_estimated: 15 },
      simulated: { mmr_rank: 2, drop_reason: 'below_threshold', selected: false },
      selectionFlip: null,
      dropReasonChanged: true,
    })
    expect(sim.rows.find((r) => r.captured.target_id === 'hap_edge')).toMatchObject({
      captured: { mmr_rank: 2, drop_reason: 'below_threshold' },
      simulated: { mmr_rank: null, mmr_score: null, drop_reason: 'pre_filtered' },
      dropReasonChanged: true,
    })
  })

  it('seats a lifted row at the minimum, and drops the same row a hair over it', () => {
    const score = happeningsUnder(LIFT, UNDER).traceOf('hap_hit')?.mmrScore ?? Number.NaN
    expect(score).toBeCloseTo(0.135, 5)

    for (const [minScoreThreshold, reason] of [
      [score, 'not_dropped'],
      [score + 1e-9, 'below_threshold'],
    ] as const) {
      const at = happeningsUnder(LIFT, { ...UNDER, minScoreThreshold })
      expect(at.traceOf('hap_hit')?.dropReason).toBe(reason)
      expectAsRanked(at.result.types.happenings, LIFT.deep, 'happenings', at.ranked)
    }
  })

  it('seats a lifted row under the minimum that its bypass exempts', () => {
    const { result, ranked, traceOf } = happeningsUnder(LIFT, lambdaOf(0.055))
    expect(traceOf('hap_old')).toMatchObject({ bypassTriggered: true, dropReason: 'not_dropped' })
    expect(traceOf('hap_old')?.mmrScore).toBeLessThan(0.15)

    const sim = result.types.happenings

    expectAsRanked(sim, LIFT.deep, 'happenings', ranked)
    expect(sim.rows.find((r) => r.captured.target_id === 'hap_old')).toMatchObject({
      captured: { mmr_rank: null },
      selectionFlip: 'seated',
    })
  })

  it.each([
    ['both over', 0.4, ['not_dropped', 'not_dropped']],
    ['one over', 0.49, ['not_dropped', 'below_threshold']],
    ['neither over', 0.5, ['below_threshold', 'below_threshold']],
  ])('with two rows lifted, %s the minimum', (_label, minScoreThreshold, reasons) => {
    const { result, ranked, traceOf } = happeningsUnder(LIFT, { kwBoost: 0.6, minScoreThreshold })
    const lifted = ['hap_hit', 'hap_hit_low']
    expect(lifted.map((id) => traceOf(id)?.mmrRank)).toEqual([1, 2])
    expect(lifted.map((id) => traceOf(id)?.dropReason)).toEqual(reasons)

    expectAsRanked(result.types.happenings, LIFT.deep, 'happenings', ranked)
  })

  it('answers a lifted row over the minimum behind a row that fell under it', () => {
    const { result, ranked, traceOf } = happeningsUnder(LATCH, UNDER)
    expect(traceOf('hap_arming')).toMatchObject({ mmrRank: 0, dropReason: 'not_dropped' })
    expect(traceOf('hap_arming')?.mmrScore).toBeLessThan(0.15)
    expect(traceOf('hap_behind')).toMatchObject({ mmrRank: 1, dropReason: 'below_threshold' })
    expect(traceOf('hap_behind')?.mmrScore).toBeGreaterThan(0.15)

    expectAsRanked(result.types['happenings'], LATCH.deep, 'happenings', ranked)
  })

  it('leaves happenings faithful when an answered chapters result keeps its selection', () => {
    const { result } = happeningsUnder(LIFT, UNDER)
    const chapters = result.types['chapters']
    const lifted = chapters.rows.find((r) => r.captured.target_id === 'chap_hit')
    expect(lifted?.simulated).toMatchObject({ mmr_rank: 2, drop_reason: 'below_threshold' })
    expectAsRanked(
      chapters,
      LIFT.deep,
      'chapters',
      oracleRank(LIFT, 'chapters', { params: withParams(LIFT, UNDER) }),
    )
    expect(faithfulnessView(result)).toEqual(FAITHFUL)
  })

  it('marks happenings when an answered chapters result drops a selected chapter', () => {
    const { result } = happeningsUnder(LIFT, { kwBoost: 0.6, minScoreThreshold: 0.5 })
    const mid = result.types['chapters'].rows.find((r) => r.captured.target_id === 'chap_mid')
    expect(mid).toMatchObject({
      simulated: { drop_reason: 'pre_filtered' },
      selectionFlip: 'dropped',
    })
    expect(faithfulnessView(result)).toEqual(MARKED)
  })

  it('still throws a plain error for a ranked row without its cost', () => {
    const corrupt = withRow(LIFT.deep, 'happenings', 'hap_edge', { tokens_estimated: null })
    const thrown = thrownBy(() => simulateCapture(corrupt, { ranker: UNDER }))
    expect(String(thrown)).toBe(
      'Error: capture happenings row hap_edge is ranked but carries no tokens_estimated',
    )
    expect(thrown?.constructor).toBe(Error)
  })
})

const [CASCADE, DEEPER, SHALLOW, ENTITY_ONLY] = await Promise.all([
  passFixture('inject', { cascade: true, cascadeMaxDepth: 2 }),
  passFixture('inject', { cascade: true, cascadeMaxDepth: 3 }),
  passFixture('inject', { cascade: true, cascadeMaxDepth: 1 }),
  passFixture('inject', { cascade: true, cascadeMaxDepth: 2, entityOnly: true }),
])

describe('simulateCapture — keyword-seats', () => {
  type SeatType = 'entities' | 'lore'
  const SEAT_TYPES: SeatType[] = ['entities', 'lore']
  const FLAT = fixtureNamed(FIXTURES, 'pass-inject')

  const expectedView = (marked: readonly SeatType[]) => ({
    entities: marked.includes('entities') ? 'keyword-seats' : true,
    lore: marked.includes('lore') ? 'keyword-seats' : true,
    happenings: true,
    threads: true,
    chapters: true,
  })

  const budgetEdit = (
    payload: ProbeCapturePayload,
    type: RetrievalType,
    direction: 'up' | 'down',
  ): SimulationEdit => {
    const captured = payload.params.retrievalBudgets[type]
    return { budgets: { [type]: direction === 'up' ? captured + 100 : captured - 1 } }
  }

  const BOTH_KINDS = ['entity', 'lore']

  it.each([
    { label: 'the cascade on', fixture: CASCADE, cascade: true, depth: 2, kinds: BOTH_KINDS },
    {
      label: 'the cascade on at depth 3',
      fixture: DEEPER,
      cascade: true,
      depth: 3,
      kinds: BOTH_KINDS,
    },
    { label: 'the cascade off', fixture: FLAT, cascade: false, depth: 2, kinds: BOTH_KINDS },
    {
      label: 'the cascade on at depth 1',
      fixture: SHALLOW,
      cascade: true,
      depth: 1,
      kinds: BOTH_KINDS,
    },
    { label: 'entity rows only', fixture: ENTITY_ONLY, cascade: true, depth: 2, kinds: ['entity'] },
  ])(
    '$label holds the injections and cascade it is named for',
    ({ fixture, cascade, depth, kinds }) => {
      for (const mode of MODES) {
        const payload = fixture[mode]
        expect(payload.params.keywordRetrieval).toMatchObject({
          mode: 'inject',
          cascade,
          cascadeMaxDepth: depth,
        })
        expect(
          [...new Set(payload.keyword_injections.map((row) => row.target_kind))].sort(),
        ).toEqual(kinds)
      }
    },
  )

  type Marks = { label: string; fixture: SimFixture; edited: SeatType; marked: SeatType[] }
  const MARKS: Marks[] = [
    { label: 'the cascade on', fixture: CASCADE, edited: 'entities', marked: SEAT_TYPES },
    { label: 'the cascade on', fixture: CASCADE, edited: 'lore', marked: SEAT_TYPES },
    { label: 'the cascade on at depth 3', fixture: DEEPER, edited: 'entities', marked: SEAT_TYPES },
    { label: 'the cascade on at depth 3', fixture: DEEPER, edited: 'lore', marked: SEAT_TYPES },
    { label: 'the cascade off', fixture: FLAT, edited: 'entities', marked: ['entities'] },
    { label: 'the cascade off', fixture: FLAT, edited: 'lore', marked: ['lore'] },
    {
      label: 'the cascade on at depth 1',
      fixture: SHALLOW,
      edited: 'entities',
      marked: ['entities'],
    },
    { label: 'the cascade on at depth 1', fixture: SHALLOW, edited: 'lore', marked: ['lore'] },
    { label: 'entity rows only', fixture: ENTITY_ONLY, edited: 'entities', marked: SEAT_TYPES },
    { label: 'entity rows only', fixture: ENTITY_ONLY, edited: 'lore', marked: [] },
  ]

  describe.each(MODES)('on a %s capture', (mode) => {
    it.each(MARKS)(
      'with $label, an $edited budget edit up and down marks $marked',
      ({ fixture, edited, marked }) => {
        const payload = fixture[mode]
        expect(payload.params.retrievalBudgets[edited]).toBeGreaterThanOrEqual(1)
        for (const direction of ['up', 'down'] as const)
          expect(
            faithfulnessView(simulateCapture(payload, budgetEdit(payload, edited, direction))),
            direction,
          ).toEqual(expectedView(marked))
      },
    )

    // Raised by 100, the chapters budget seats the two chapters the captured one overflowed.
    it.each([
      { label: 'both keyword budgets', types: SEAT_TYPES, ranker: {}, moved: false },
      { label: 'all five budgets', types: TYPES, ranker: {}, moved: true },
      {
        label: 'both keyword budgets and the threshold',
        types: SEAT_TYPES,
        ranker: { minScoreThreshold: 0.2 },
        moved: false,
      },
      {
        label: 'all five budgets and the threshold',
        types: TYPES,
        ranker: { minScoreThreshold: 0.2 },
        moved: true,
      },
    ])(
      'marks entities and lore when one edit holds $label, with the cascade off',
      ({ types, ranker, moved }) => {
        const payload = FLAT[mode]
        const { retrievalBudgets } = payload.params
        const budgets: Partial<Record<RetrievalType, number>> = Object.fromEntries(
          types.map((type) => [type, retrievalBudgets[type] + 100]),
        )

        const result = simulateCapture(payload, { budgets, ranker })

        expect(faithfulnessView(result)).toEqual({
          ...expectedView(SEAT_TYPES),
          happenings: moved ? 'chapter-boost' : true,
        })
        const params = withParams(FLAT, ranker)
        for (const type of TYPES) {
          const ranked = oracleRank(FLAT, type, { budget: budgets[type], params })
          expectAsRanked(result.types[type], payload, type, ranked)
        }
      },
    )

    it.each(SEAT_TYPES)('still returns the computed %s result when marked', (type) => {
      const payload = deepFreeze(structuredClone(CASCADE[mode]))
      const budget = payload.params.retrievalBudgets[type] + 100
      const result = simulateCapture(payload, { budgets: { [type]: budget } })

      expect(result.types[type].faithful).toBe(false)
      // The other seat type is marked too and the rest aren't: none of them may move.
      for (const other of TYPES) {
        const ranked = oracleRank(CASCADE, other, other === type ? { budget } : {})
        expectAsRanked(result.types[other], payload, other, ranked)
      }
      expect(payload).toEqual(CASCADE[mode])
    })

    it.each([
      { row: 'cut', seated: false, cascade: 'off', fixture: FLAT, both: false },
      { row: 'seated', seated: true, cascade: 'off', fixture: FLAT, both: false },
      { row: 'cut', seated: false, cascade: 'on', fixture: CASCADE, both: true },
      { row: 'seated', seated: true, cascade: 'on', fixture: CASCADE, both: true },
    ])(
      'counts a $row row alone as a match of its kind, with the cascade $cascade',
      ({ seated, fixture, both }) => {
        for (const type of SEAT_TYPES) {
          const kind = type === 'entities' ? 'entity' : 'lore'
          const rows = fixture[mode].keyword_injections.filter(
            (row) => row.target_kind === kind && row.seated === seated,
          )
          expect(rows.length, type).toBeGreaterThan(0)
          const payload = { ...fixture[mode], keyword_injections: rows }
          expect(
            faithfulnessView(simulateCapture(payload, budgetEdit(payload, type, 'up'))),
            type,
          ).toEqual(expectedView(both ? SEAT_TYPES : [type]))
        }
      },
    )

    it.each(['happenings', 'threads'] as const)(
      'leaves both faithful under a %s budget edit',
      (type) => {
        const payload = CASCADE[mode]
        const view = faithfulnessView(simulateCapture(payload, budgetEdit(payload, type, 'up')))
        expect(view).toEqual(expectedView([]))
      },
    )

    it('leaves both faithful under a chapters budget edit', () => {
      const payload = CASCADE[mode]
      const budget = payload.params.retrievalBudgets.chapters + 100
      // The raised budget seats a chapter the capture cut, which moves the boost.
      expect(seatsOf(oracleRank(CASCADE, 'chapters', { budget }))).not.toEqual(
        seatsOf(oracleRank(CASCADE, 'chapters')),
      )
      const view = faithfulnessView(simulateCapture(payload, budgetEdit(payload, 'chapters', 'up')))
      expect(view).toEqual({ ...expectedView([]), happenings: 'chapter-boost' })
    })

    it('leaves both faithful under a minScoreThreshold edit alone', () => {
      const payload = CASCADE[mode]
      const minScoreThreshold = payload.params.ranker.minScoreThreshold + 0.05
      const result = simulateCapture(payload, { ranker: { minScoreThreshold } })
      expect(faithfulnessView(result)).toEqual(expectedView([]))
    })

    it('leaves both faithful when the capture holds no injections', () => {
      const payload = fixtureNamed(FIXTURES, 'pass-boost')[mode]
      expect(payload.keyword_injections).toEqual([])
      for (const type of SEAT_TYPES) {
        const result = simulateCapture(payload, budgetEdit(payload, type, 'up'))
        expect(faithfulnessView(result), type).toEqual(expectedView([]))
      }
    })

    it('leaves both faithful when the edited budget equals the captured one', () => {
      const payload = CASCADE[mode]
      const { entities, lore } = payload.params.retrievalBudgets
      const result = simulateCapture(payload, { budgets: { entities, lore } })
      expect(faithfulnessView(result)).toEqual(expectedView([]))
    })
  })

  it('leaves both faithful under a lambda or pinBoost edit of their own', () => {
    const { deep } = CASCADE
    const { lambda, pinBoost } = deep.params.ranker
    const nudged = (values: Record<RetrievalType, number>) => ({
      entities: values.entities + 0.1,
      lore: values.lore + 0.1,
    })
    const result = simulateCapture(deep, {
      ranker: { lambda: nudged(lambda), pinBoost: nudged(pinBoost) },
    })
    expect(faithfulnessView(result)).toEqual(expectedView([]))
  })
})

const [CHAPTER_TAIL, CHAPTER_ORDER, CHAPTERLESS] = await Promise.all([
  chapterTailFixture(),
  chapterOrderFixture(),
  chapterlessFixture(),
])

const FAITHFUL = { happenings: true, chapters: true, threads: true, entities: true, lore: true }
const MARKED = { ...FAITHFUL, happenings: 'chapter-boost' }

const chapterIds = (ranked: RankedType): string[] => ranked.selected.map((row) => row.id).sort()

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i])

describe('simulateCapture — chapter-boost', () => {
  const fixture = fixtureNamed(FIXTURES, 'chapter-boost')

  const thresholdThat = (moves: boolean): number => {
    const before = chapterIds(oracleRank(fixture, 'chapters'))
    const found = thresholdsOf(fixture.light).find((threshold) => {
      const params = withParams(fixture, { minScoreThreshold: threshold })
      return sameIds(chapterIds(oracleRank(fixture, 'chapters', { params })), before) !== moves
    })
    if (found === undefined)
      throw new Error(`no threshold ${moves ? 'moves' : 'keeps'} the captured chapter set`)
    return found
  }

  it('holds happenings its captured chapters boosted', () => {
    expect(fixture.light.pools.happenings.some((row) => row.chapter_boost_applied)).toBe(true)
  })

  describe.each(MODES)('on a %s capture', (mode) => {
    it('marks happenings when a threshold edit moves the chapter set', () => {
      const minScoreThreshold = thresholdThat(true)
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { ranker: { minScoreThreshold } })),
      ).toEqual(MARKED)
    })

    it('leaves happenings faithful when a threshold edit keeps the chapter set', () => {
      const minScoreThreshold = thresholdThat(false)
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { ranker: { minScoreThreshold } })),
      ).toEqual(FAITHFUL)
    })

    it('marks happenings when a chapters budget edit moves the chapter set', () => {
      // One token short of what chapters spent, so the last chapter seated no longer fits.
      const budget = Math.max(0, tokensUsedOf(fixture[mode], 'chapters') - 1)
      expect(
        sameIds(
          chapterIds(oracleRank(fixture, 'chapters', { budget })),
          chapterIds(oracleRank(fixture, 'chapters')),
        ),
      ).toBe(false)
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { budgets: { chapters: budget } })),
      ).toEqual(MARKED)
    })

    it('leaves happenings faithful when a chapters budget edit keeps the chapter set', () => {
      // Exactly what chapters spent: a different budget that seats the same two.
      const budget = tokensUsedOf(fixture[mode], 'chapters')
      expect(budget).not.toBe(fixture[mode].params.retrievalBudgets.chapters)
      expect(chapterIds(oracleRank(fixture, 'chapters', { budget }))).toEqual(['ch_1', 'ch_2'])
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { budgets: { chapters: budget } })),
      ).toEqual(FAITHFUL)
    })

    it('marks happenings when a chapters budget edit only adds a chapter', () => {
      const budget = fixture[mode].params.retrievalBudgets.chapters + 1
      expect(chapterIds(oracleRank(fixture, 'chapters'))).toEqual(['ch_1', 'ch_2'])
      expect(chapterIds(oracleRank(fixture, 'chapters', { budget }))).toEqual([
        'ch_1',
        'ch_2',
        'ch_3',
      ])
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { budgets: { chapters: budget } })),
      ).toEqual(MARKED)
    })

    it('marks happenings when a chapters budget of 0 unseats every chapter', () => {
      expect(chapterIds(oracleRank(fixture, 'chapters', { budget: 0 }))).toEqual([])
      expect(
        faithfulnessView(simulateCapture(fixture[mode], { budgets: { chapters: 0 } })),
      ).toEqual(MARKED)
    })

    // Marked on the moved set alone: no happening here lies in any chapter's range.
    it('marks happenings when the capture boosted none of them', () => {
      const unboosted = fixtureNamed(FIXTURES, 'pre-filtered')
      expect(unboosted[mode].pools.happenings.some((row) => row.chapter_boost_applied)).toBe(false)
      expect(chapterIds(oracleRank(unboosted, 'chapters'))).toEqual(['ch_1', 'ch_2', 'ch_3'])

      expect(faithfulnessView(simulateCapture(unboosted[mode], {}))).toEqual(FAITHFUL)
      expect(
        faithfulnessView(simulateCapture(unboosted[mode], { budgets: { chapters: 0 } })),
      ).toEqual(MARKED)
    })

    it('marks happenings when an edit seats the first chapter of a capture that seated none', () => {
      const payload = CHAPTERLESS[mode]
      const cheapest = Math.min(...payload.pools.chapters.map((r) => r.tokens_estimated ?? NaN))
      expect(payload.pools.chapters.map((r) => r.selected)).toEqual([false, false, false])
      expect(chapterIds(oracleRank(CHAPTERLESS, 'chapters', { budget: cheapest }))).toHaveLength(1)

      expect(faithfulnessView(simulateCapture(payload, {}))).toEqual(FAITHFUL)
      expect(
        faithfulnessView(simulateCapture(payload, { budgets: { chapters: cheapest } })),
      ).toEqual(MARKED)
    })

    it('still returns the computed happenings result when marked', () => {
      const payload = fixture[mode]
      const chapters = tokensUsedOf(payload, 'chapters') - 1
      const happenings = tokensUsedOf(payload, 'happenings') - 1
      const ranked = oracleRank(fixture, 'happenings', { budget: happenings })
      expect(seatsOf(ranked)).not.toEqual(seatsOf(oracleRank(fixture, 'happenings')))

      const result = simulateCapture(payload, { budgets: { chapters, happenings } })

      expect(faithfulnessView(result)).toEqual(MARKED)
      expectAsRanked(result.types['happenings'], payload, 'happenings', ranked)
    })
  })
})

describe('simulateCapture — the chapter boost under a deep edit', () => {
  it('leaves happenings faithful when only the boost itself is edited', () => {
    const fixture = fixtureNamed(FIXTURES, 'chapter-boost')
    const { traces } = oracleRank(fixture, 'happenings', {
      params: withParams(fixture, { chapterBoost: 2 }),
    })
    expect(traces).not.toEqual(oracleRank(fixture, 'happenings').traces)

    const result = simulateCapture(fixture.deep, { ranker: { chapterBoost: 2 } })

    expect(faithfulnessView(result)).toEqual(FAITHFUL)
  })

  it.each<[label: string, over: Partial<RankerParams>, seated: string[]]>([
    [
      'a weights edit that swaps a chapter',
      { weights: { action: 0, digest: 0.25, summary: 0.2, direct: 0.25 } },
      ['ch_2', 'ch_3'],
    ],
    ['a lambdaDiv edit that drops every chapter', { lambdaDiv: 0.2 }, []],
  ])('marks happenings under %s', (_label, over, seated) => {
    const params = withParams(CHAPTER_ORDER, over)
    const ranked = (type: RetrievalType) => oracleRank(CHAPTER_ORDER, type, { params })
    expect(chapterIds(oracleRank(CHAPTER_ORDER, 'chapters'))).toEqual(['ch_1', 'ch_2'])
    expect(chapterIds(ranked('chapters'))).toEqual(seated)

    const result = simulateCapture(CHAPTER_ORDER.deep, { ranker: over })

    expect(faithfulnessView(result)).toEqual(MARKED)
    for (const type of TYPES)
      expectAsRanked(result.types[type], CHAPTER_ORDER.deep, type, ranked(type))
  })
})

describe('simulateCapture — the chapter set is compared by membership', () => {
  const fixture = CHAPTER_ORDER
  const inOrder = (ranked: RankedType): string[] => ranked.selected.map((row) => row.id)

  it.each(MODES)('marks happenings when a %s capture swaps one chapter for another', (mode) => {
    const payload = fixture[mode]
    const costOf = (id: string): number =>
      payload.pools.chapters.find((row) => row.target_id === id)?.tokens_estimated ?? Number.NaN
    const budget = costOf('ch_1') + costOf('ch_3')
    expect(chapterIds(oracleRank(fixture, 'chapters'))).toEqual(['ch_1', 'ch_2'])
    expect(chapterIds(oracleRank(fixture, 'chapters', { budget }))).toEqual(['ch_1', 'ch_3'])

    expect(faithfulnessView(simulateCapture(payload, { budgets: { chapters: budget } }))).toEqual(
      MARKED,
    )
  })

  it('leaves happenings faithful when a weights edit only reorders the chapters', () => {
    const weights = { action: 0.1 }
    const params = withParams(fixture, {
      weights: { ...fixture.inputs.params.weights, ...weights },
    })
    const ranked = oracleRank(fixture, 'chapters', { params })
    expect(inOrder(oracleRank(fixture, 'chapters'))).toEqual(['ch_1', 'ch_2'])
    expect(inOrder(ranked)).toEqual(['ch_2', 'ch_1'])

    const result = simulateCapture(fixture.deep, { ranker: { weights } })

    expect(faithfulnessView(result)).toEqual(FAITHFUL)
    expectAsRanked(result.types['chapters'], fixture.deep, 'chapters', ranked)
  })
})

describe('simulateCapture — a moved chapter set beside a keyword budget', () => {
  it.each(MODES)('marks both reasons on a %s capture', (mode) => {
    const payload = CASCADE[mode]
    const chapters = 100_000
    const entities = payload.params.retrievalBudgets.entities + 100
    expect(chapterIds(oracleRank(CASCADE, 'chapters', { budget: chapters }))).not.toEqual(
      chapterIds(oracleRank(CASCADE, 'chapters')),
    )

    const result = simulateCapture(payload, { budgets: { chapters, entities } })

    expect(faithfulnessView(result)).toEqual({
      ...MARKED,
      entities: 'keyword-seats',
      lore: 'keyword-seats',
    })
    const budgets: Partial<Record<RetrievalType, number>> = { chapters, entities }
    for (const type of TYPES) {
      const ranked = oracleRank(CASCADE, type, { budget: budgets[type] })
      expectAsRanked(result.types[type], payload, type, ranked)
    }
  })
})

describe('simulateCapture — a chapter lifted out of the tail', () => {
  const fixture = CHAPTER_TAIL
  const KW_BOOST = 0.6

  it('holds a chapter tail and boosted happenings, and is faithful under no edit', () => {
    const idsWhere = (type: RetrievalType, matches: (row: CaptureCandidate) => boolean): string[] =>
      fixture.deep.pools[type]
        .filter(matches)
        .map((row) => row.target_id)
        .sort()

    expect(idsWhere('chapters', (row) => row.selected)).toEqual([
      'chap_tail_0',
      'chap_tail_1',
      'chap_tail_2',
    ])
    expect(idsWhere('chapters', (row) => row.drop_reason === 'pre_filtered')).toEqual([
      'chap_tail_3',
      'chap_tail_4',
    ])
    expect(idsWhere('chapters', (row) => row.kw_boost_value > 0)).toEqual(['chap_tail_4'])
    expect(idsWhere('happenings', (row) => row.chapter_boost_applied)).toEqual(['hap_tail_0'])
    expect(faithfulnessView(simulateCapture(fixture.deep, {}))).toEqual(FAITHFUL)
  })

  it('marks happenings chapter-boost when a kwBoost edit seats a cut chapter', () => {
    // kwBoost alone leaves the other types as captured: weights move happenings, and budgets show
    // on the empty pools' funnels.
    const weights = { action: 0.6 }
    const budgets = { entities: 500, lore: 600, threads: 700 }
    const budgetOf: Partial<Record<RetrievalType, number>> = budgets
    const params = withParams(fixture, {
      kwBoost: KW_BOOST,
      weights: { ...fixture.inputs.params.weights, ...weights },
    })
    const ranked = (type: RetrievalType) =>
      oracleRank(fixture, type, { params, budget: budgetOf[type] })
    expect(liftsTail(fixture.deep, 'chapters', ranked('chapters'))).toBe(true)
    expect(ranked('chapters').selected.map((c) => c.id)).toContain('chap_tail_4')
    expect(liftsTail(fixture.deep, 'happenings', ranked('happenings'))).toBe(false)
    expect(ranked('happenings').traces).not.toEqual(oracleRank(fixture, 'happenings').traces)
    for (const type of ['entities', 'lore', 'threads'] as const)
      expect(ranked(type).funnel).not.toEqual(oracleRank(fixture, type).funnel)

    const result = simulateCapture(fixture.deep, {
      budgets,
      ranker: { kwBoost: KW_BOOST, weights },
    })

    expect(faithfulnessView(result)).toEqual(MARKED)
    for (const type of TYPES) expectAsRanked(result.types[type], fixture.deep, type, ranked(type))
  })
})
