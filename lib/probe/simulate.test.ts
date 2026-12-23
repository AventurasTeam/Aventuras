import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, ProbeCapturePayload } from '@/lib/db'
import {
  simulateCapture,
  type SimulatedSeat,
  type SimulatedValues,
  type SimulationEdit,
  type SimulationResult,
  type TypeSimulation,
} from '@/lib/probe'
import {
  RETRIEVAL_TYPES,
  type RankedType,
  type RankerParams,
  type RetrievalType,
} from '@/lib/retrieval'

import { allFixtures, oracleRank, type SimFixture } from './__tests__/sim-fixtures'

const FIXTURES = await allFixtures()
const MODES: ('light' | 'deep')[] = ['light', 'deep']
const TYPES = [...RETRIEVAL_TYPES]

function fixtureNamed(name: string): SimFixture {
  const fixture = FIXTURES.find((f) => f.name === name)
  if (fixture === undefined) throw new Error(`no fixture named ${name}`)
  return fixture
}

function simulationOf(result: SimulationResult, type: RetrievalType): TypeSimulation {
  const sim = result.types[type]
  if (sim.status !== 'simulated') throw new Error(`${type} came back refused: ${sim.reason}`)
  return sim
}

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
  ranked.selected.map((r) => ({
    via: 'vector' in r ? 'ranked' : 'keyword',
    target_kind: r.kind,
    target_id: r.id,
    display_name: r.displayName,
  }))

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

const thrownBy = (run: () => unknown): Error | undefined => {
  try {
    run()
  } catch (error) {
    return error as Error
  }
  return undefined
}

describe.each(FIXTURES)('identity — $name', (fixture) => {
  describe.each(MODES)('%s capture', (mode) => {
    it.each(TYPES)('reproduces %s under an empty edit', (type) => {
      const payload = fixture[mode]
      const result = simulateCapture(payload, {})
      const sim = simulationOf(result, type)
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
  ])('%s, on %s %s', (_label, name, type, modes, edit, oracle) => {
    const fixture = fixtureNamed(name)
    const ranked = oracleRank(fixture, type, oracle(fixture.inputs.params))

    // An edit the ranker ignores would pass against a simulator that ignores it too.
    expect(ranked.traces).not.toEqual(oracleRank(fixture, type).traces)
    for (const mode of modes) {
      const result = simulateCapture(fixture[mode], edit)
      expectAsRanked(simulationOf(result, type), fixture[mode], type, ranked)
    }
  })

  it.each(MODES)('undefined leaves keep every captured value of a %s capture', (mode) => {
    const fixture = fixtureNamed('pass-inject')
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
      expectAsRanked(simulationOf(result, type), fixture[mode], type, oracleRank(fixture, type))
    }
  })

  it('leaves a param the capture lacks missing, for the replay to refuse', () => {
    const { deep } = fixtureNamed('saturated')
    const { direct: _, ...weights } = deep.params.ranker.weights
    const damaged = {
      ...deep,
      params: { ...deep.params, ranker: { ...deep.params.ranker, weights } },
    } as ProbeCapturePayload

    expect(() => simulateCapture(damaged, { ranker: { weights: { direct: 0.25 } } })).toThrow(
      /weights\.direct/,
    )
  })
})

describe('the change flags', () => {
  it('names the rows a lowered threshold seats, with no score moved', () => {
    const { light } = fixtureNamed('two-trap')
    const result = simulateCapture(light, { ranker: { minScoreThreshold: 0.04 } })

    expect(flagsOf(simulationOf(result, 'happenings'))).toEqual({
      tw_rebound: ['seated', false, true, false],
      tw_tail_a: ['seated', false, true, false],
      tw_bypassed: [null, false, false, false],
      tw_tail_b: [null, false, false, false],
    })
  })

  it('names the row that loses its seat with its bypass, and the score that moved with it', () => {
    const { deep } = fixtureNamed('two-trap')
    const result = simulateCapture(deep, { ranker: { tauRevive: 0.99 } })

    expect(flagsOf(simulationOf(result, 'happenings'))).toEqual({
      tw_bypassed: ['dropped', true, true, true],
      tw_rebound: [null, true, false, false],
      tw_tail_a: [null, false, false, false],
      tw_tail_b: [null, false, false, false],
    })
  })

  it('marks a changed drop reason on a row that stays dropped', () => {
    const { light } = fixtureNamed('saturated')
    const rows = simulationOf(
      simulateCapture(light, { budgets: { happenings: 1 } }),
      'happenings',
    ).rows.filter((r) => r.captured.drop_reason === 'over_budget')

    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.simulated.drop_reason).toBe('candidate_too_large')
      expect([row.selectionFlip, row.dropReasonChanged]).toEqual([null, true])
    }
  })

  it.each(['sim_blend', 'recency_factor', 'kw_boost_value', 'final_score', 'mmr_score'] as const)(
    'counts a move of %s alone, however small, as a moved score',
    (field) => {
      const { deep } = fixtureNamed('saturated')
      const row = deep.pools.happenings.find((r) => r.target_id === 'hp_0')
      const nudged = withRow(deep, 'happenings', 'hp_0', {
        [field]: (row?.[field] ?? Number.NaN) + 1e-12,
      })
      const { rows } = simulationOf(simulateCapture(nudged, {}), 'happenings')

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

describe('the light path refuses ranked rows it cannot walk', () => {
  const light = fixtureNamed('pass-boost').light
  const ranked = light.pools.happenings.filter((r) => r.mmr_rank !== null)
  const last = ranked.length - 1
  const atRank = (rank: number): string => {
    const row = ranked.find((r) => r.mmr_rank === rank)
    if (row === undefined) throw new Error(`no happenings row at rank ${rank}`)
    return row.target_id
  }

  it('walks the unedited capture', () => {
    expect(ranked.length).toBeGreaterThan(1)
    expect(() => simulateCapture(light, {})).not.toThrow()
  })

  it.each<[string, () => ProbeCapturePayload, RegExp]>([
    [
      'a repeated mmr_rank',
      () => withRow(light, 'happenings', atRank(1), { mmr_rank: 0 }),
      /repeats mmr_rank 0/,
    ],
    [
      'a negative mmr_rank',
      () => withRow(light, 'happenings', atRank(0), { mmr_rank: -1 }),
      new RegExp(`mmr_rank -1, outside 0\\.\\.${last}`),
    ],
    [
      'a fractional mmr_rank',
      () => withRow(light, 'happenings', atRank(0), { mmr_rank: 0.5 }),
      new RegExp(`mmr_rank 0.5, outside 0\\.\\.${last}`),
    ],
    [
      'a gap in the ranks',
      () => withRow(light, 'happenings', atRank(last), { mmr_rank: last + 1 }),
      new RegExp(`outside 0\\.\\.${last}`),
    ],
    [
      'a ranked row with no mmr_score',
      () => withRow(light, 'happenings', atRank(0), { mmr_score: null }),
      /carries no mmr_score/,
    ],
    [
      'a ranked row with no tokens_estimated',
      () => withRow(light, 'happenings', atRank(0), { tokens_estimated: null }),
      /carries no tokens_estimated/,
    ],
  ])('throws a plain Error on %s', (_label, corrupt, message) => {
    const thrown = thrownBy(() => simulateCapture(corrupt(), {}))

    expect(String(thrown)).toMatch(message)
    expect(thrown?.constructor).toBe(Error)
  })

  it('reports a corrupt chapters pool before any other', () => {
    const { light: whole } = fixtureNamed('pass-boost')
    const corrupt = RETRIEVAL_TYPES.reduce((payload, type) => {
      const first = payload.pools[type].find((r) => r.mmr_rank === 0)
      return withRow(payload, type, first?.target_id ?? '', { mmr_score: null })
    }, whole)

    expect(() => simulateCapture(corrupt, {})).toThrow(/^capture chapters row/)
  })
})

describe('the deep path', () => {
  it('throws on a captured row the replay ranks no trace for', () => {
    const { deep } = fixtureNamed('pass-inject')
    const [row] = deep.pools.lore
    const corrupt: ProbeCapturePayload = {
      ...deep,
      keyword_injections: deep.keyword_injections.map((i) =>
        i.target_kind === 'lore' && i.seated ? { ...i, target_id: row.target_id } : i,
      ),
    }

    expect(() => simulateCapture(corrupt, {})).toThrow(
      `replay traced no row for capture lore row ${row.target_id}`,
    )
  })
})
