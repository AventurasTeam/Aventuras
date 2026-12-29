import { describe, expect, it } from 'vitest'

import type { DropReason } from '@/lib/db'
import {
  decodeCapture,
  mergeRankerParams,
  replayType,
  simulateCapture,
  SimulationRefusedError,
  type SimulatedRow,
  type SimulationResult,
  type UnfaithfulReason,
} from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { captureRowOf } from './build-capture'
import { SIM_CASES } from './simulate-cases'
import { formatScore } from '../../format'
import { revivedSet, rowsOf, type ScoreRow } from '../sections/score-rows'

type CaseName = keyof typeof SIM_CASES
type Answering = Exclude<CaseName, 'nullBudget' | 'rowWithoutCost'>
type Mark = UnfaithfulReason | 'refused'
type Moved = [id: string, flip: SimulatedRow['selectionFlip'], result: DropReason]

type Expected = {
  mode: 'light' | 'deep'
  /** The types that aren't simulated and faithful. */
  marks: Partial<Record<RetrievalType, Mark>>
  /** Every row whose seat or result changed. */
  moved: Moved[]
}

const EXPECTED: Record<Answering, Expected> = {
  dropTwo: {
    mode: 'light',
    marks: {},
    moved: [
      ['en_crowd_3', 'dropped', 'over_budget'],
      ['en_crowd_4', 'dropped', 'over_budget'],
    ],
  },
  raiseOne: { mode: 'light', marks: {}, moved: [['en_crowd_4', 'seated', 'not_dropped']] },
  thresholdRevives: { mode: 'light', marks: {}, moved: [] },
  keywordSeatsOne: {
    mode: 'light',
    marks: { entities: 'keyword-seats' },
    moved: [
      ['en_crowd_3', 'dropped', 'over_budget'],
      ['en_crowd_4', 'dropped', 'over_budget'],
    ],
  },
  keywordSeatsBoth: {
    mode: 'light',
    marks: { entities: 'keyword-seats', lore: 'keyword-seats' },
    moved: [
      ['en_ranked_3', 'dropped', 'over_budget'],
      ['en_ranked_4', 'dropped', 'over_budget'],
    ],
  },
  chapterBoost: {
    mode: 'light',
    marks: { happenings: 'chapter-boost' },
    moved: [['ch_second', 'dropped', 'over_budget']],
  },
  threeMarked: {
    mode: 'light',
    marks: { entities: 'keyword-seats', lore: 'keyword-seats', happenings: 'chapter-boost' },
    moved: [
      ['en_crowd_3', 'dropped', 'over_budget'],
      ['en_crowd_4', 'dropped', 'over_budget'],
      ['ch_second', 'dropped', 'over_budget'],
    ],
  },
  overspend: {
    mode: 'light',
    marks: { lore: 'keyword-seats' },
    moved: [['lo_near', 'dropped', 'candidate_too_large']],
  },
  scoreMoves: {
    mode: 'deep',
    marks: {},
    moved: [
      ['en_lost', 'dropped', 'below_threshold'],
      ['hp_tide', 'seated', 'not_dropped'],
    ],
  },
  rankOnly: { mode: 'deep', marks: {}, moved: [] },
  liftedUnderTheMinimum: {
    mode: 'deep',
    marks: {},
    moved: [
      ['hp_tail', null, 'below_threshold'],
      ['hp_gen_160', null, 'pre_filtered'],
    ],
  },
  refusedOne: {
    mode: 'deep',
    marks: { happenings: 'refused' },
    moved: [['en_named', 'seated', 'not_dropped']],
  },
  refusedChapters: {
    mode: 'deep',
    marks: { chapters: 'refused', happenings: 'chapter-boost' },
    moved: [],
  },
  refusedChaptersAndHappenings: {
    mode: 'deep',
    marks: { chapters: 'refused', happenings: 'refused' },
    moved: [],
  },
  refusedEntitiesAndHappenings: {
    mode: 'deep',
    marks: { entities: 'refused', happenings: 'refused' },
    moved: [],
  },
  refusedBesideMovedChapters: {
    mode: 'deep',
    marks: { entities: 'refused', happenings: 'chapter-boost' },
    moved: [['ch_second', 'dropped', 'over_budget']],
  },
  refusedExemptRow: { mode: 'deep', marks: { happenings: 'refused' }, moved: [] },
  refusedAll: {
    mode: 'deep',
    marks: {
      entities: 'refused',
      lore: 'refused',
      happenings: 'refused',
      threads: 'refused',
      chapters: 'refused',
    },
    moved: [],
  },
}

const EVERY = Object.keys(SIM_CASES) as CaseName[]
const ANSWERING = Object.keys(EXPECTED) as Answering[]

const statusOf = (result: SimulationResult, type: RetrievalType): Mark | 'faithful' => {
  const found = result.types[type]
  if (found.status === 'refused') return 'refused'
  return found.faithful ? 'faithful' : found.reason
}

const statusesOf = (result: SimulationResult) =>
  Object.fromEntries(RETRIEVAL_TYPES.map((type) => [type, statusOf(result, type)]))

const ALL_FAITHFUL = Object.fromEntries(RETRIEVAL_TYPES.map((type) => [type, 'faithful']))

const movedOf = (result: SimulationResult): Moved[] =>
  RETRIEVAL_TYPES.flatMap((type) => {
    const found = result.types[type]
    return found.status === 'refused' ? [] : [...found.rows]
  })
    .filter((row) => row.selectionFlip !== null || row.dropReasonChanged)
    .map((row): Moved => [row.captured.target_id, row.selectionFlip, row.simulated.drop_reason])

function rowsUnder(name: Answering, type: RetrievalType): readonly SimulatedRow[] {
  const { payload, edit } = SIM_CASES[name]
  const found = simulateCapture(payload(), edit).types[type]
  if (found.status === 'refused') throw new Error(`${name}: ${type} came back refused`)
  return found.rows
}

const revivedIds = (rows: readonly ScoreRow[], minimum: number): string[] =>
  [...revivedSet(rows, minimum)].map((row) => row.captured.target_id)

const thrownBy = (run: () => unknown): unknown => {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

describe.each(EVERY)('%s', (name) => {
  it('is built once, frozen, and opens whole from storage', () => {
    const payload = SIM_CASES[name].payload()
    expect(SIM_CASES[name].payload()).toBe(payload)
    expect(() => {
      payload.queries[0].text = 'written'
    }).toThrow(TypeError)
    expect(Object.isFrozen(payload.params.ranker.weights)).toBe(true)
    expect(decodeCapture(captureRowOf(payload)).payload).toEqual(payload)
  })
})

describe.each(ANSWERING)('%s', (name) => {
  const { payload, edit } = SIM_CASES[name]
  const { mode, marks, moved } = EXPECTED[name]

  it('is faithful, with no row changed, under an empty edit', () => {
    const result = simulateCapture(payload(), {})
    expect(result.mode).toBe(mode)
    expect(statusesOf(result)).toEqual(ALL_FAITHFUL)
    expect(movedOf(result)).toEqual([])
  })

  it('gives the result its name says under its edit', () => {
    const result = simulateCapture(payload(), edit)
    expect(statusesOf(result)).toEqual({ ...ALL_FAITHFUL, ...marks })
    expect(movedOf(result)).toEqual(moved)
  })
})

describe('the budget cases', () => {
  it('raiseOne seats a row the captured budget had no room left for', () => {
    const row = SIM_CASES.raiseOne
      .payload()
      .pools.entities.find((at) => at.target_id === 'en_crowd_4')
    expect(row?.drop_reason).toBe('over_budget')
  })

  it('overspend reports the match it seats over a budget of 1', () => {
    const { payload, edit } = SIM_CASES.overspend
    const [match, ...others] = payload().keyword_injections
    expect(others).toEqual([])
    expect(match).toMatchObject({ target_kind: 'lore', seated: true })
    expect(match.tokens_estimated).toBeGreaterThan(1)
    expect(simulateCapture(payload(), edit).types.lore).toMatchObject({
      funnel: { tokens_used: match.tokens_estimated, type_budget: 1 },
    })
  })
})

describe('the marked cases', () => {
  it('keywordSeatsOne leaves lore faithful by the depth, not for want of a match', () => {
    const { params, keyword_injections } = SIM_CASES.keywordSeatsOne.payload()
    expect(params.keywordRetrieval).toMatchObject({ cascade: true, cascadeMaxDepth: 1 })
    expect(keyword_injections.map((match) => [match.target_kind, match.seated])).toEqual([
      ['entity', true],
      ['lore', true],
    ])
  })

  it.each(['chapterBoost', 'threeMarked', 'refusedChapters'] as const)(
    '%s holds a happening the captured chapters boosted',
    (name) => {
      const { happenings } = SIM_CASES[name].payload().pools
      expect(happenings.some((row) => row.chapter_boost_applied)).toBe(true)
    },
  )
})

describe('the revived rows', () => {
  it('thresholdRevives changes one mark and nothing else', () => {
    const { payload, edit } = SIM_CASES.thresholdRevives
    const { params, pools } = payload()
    const { minScoreThreshold } = mergeRankerParams(params.ranker, edit.ranker)
    const captured = RETRIEVAL_TYPES.flatMap((type) =>
      revivedIds(rowsOf(pools[type]), params.ranker.minScoreThreshold),
    )
    const simulated = RETRIEVAL_TYPES.flatMap((type) =>
      revivedIds(rowsUnder('thresholdRevives', type), minScoreThreshold),
    )
    expect(captured).toEqual([])
    expect(simulated).toEqual(['hp_vow'])
  })

  it('scoreMoves revives a row whose seat and shown score stay', () => {
    const { params, pools } = SIM_CASES.scoreMoves.payload()
    const minimum = params.ranker.minScoreThreshold
    const captured = RETRIEVAL_TYPES.flatMap((type) => revivedIds(rowsOf(pools[type]), minimum))
    const simulated = RETRIEVAL_TYPES.flatMap((type) =>
      revivedIds(rowsUnder('scoreMoves', type), minimum),
    )
    expect(captured).toEqual([])
    expect(simulated).toEqual(['hp_oath'])

    const oath = rowsUnder('scoreMoves', 'happenings').find(
      (row) => row.captured.target_id === 'hp_oath',
    )
    expect(oath).toMatchObject({
      captured: { mmr_rank: 2, drop_reason: 'not_dropped' },
      simulated: { mmr_rank: 3, drop_reason: 'not_dropped' },
    })
    expect(formatScore(oath?.captured.final_score ?? Number.NaN)).toBe('0.29')
    expect(formatScore(oath?.simulated.final_score ?? Number.NaN)).toBe('0.29')
  })
})

describe('the scores', () => {
  it('scoreMoves moves them up and down, and one not at all', () => {
    const scores = rowsUnder('scoreMoves', 'entities').map(({ captured, simulated }) => [
      captured.target_id,
      formatScore(captured.final_score),
      formatScore(simulated.final_score),
    ])
    expect(scores).toEqual([
      ['en_up', '0.55', '0.69'],
      ['en_down', '0.65', '0.51'],
      ['en_even', '0.60', '0.60'],
      ['en_lost', '0.29', '0.18'],
    ])
  })

  it.each(RETRIEVAL_TYPES)('scoreMoves holds %s whose shown scores rise and fall', (type) => {
    const moves = rowsUnder('scoreMoves', type).map(({ captured, simulated }) =>
      Math.sign(
        Number(formatScore(simulated.final_score)) - Number(formatScore(captured.final_score)),
      ),
    )
    expect(moves).toEqual(expect.arrayContaining([1, -1]))
  })

  it('scoreMoves has four live queries, an asked-for one among them', () => {
    const { queries } = SIM_CASES.scoreMoves.payload()
    expect(queries.map((query) => query.text !== '')).toEqual([true, true, true, true])
    expect(queries[3].source).toBe('classifier_emitted')
  })

  it('rankOnly moves two ranks and no score', () => {
    const ranks = rowsUnder('rankOnly', 'entities').map(({ captured, simulated }) => [
      captured.target_id,
      captured.mmr_rank,
      simulated.mmr_rank,
    ])
    expect(ranks).toEqual([
      ['en_warden', 0, 0],
      ['en_deputy', 2, 1],
      ['en_ferry', 1, 2],
      ['en_under', 3, 3],
    ])
    for (const { captured, simulated } of RETRIEVAL_TYPES.flatMap((type) => [
      ...rowsUnder('rankOnly', type),
    ]))
      expect(simulated.final_score, captured.target_id).toBe(captured.final_score)
  })
})

describe('the rows an edit moves over the pre-filter', () => {
  it('liftedUnderTheMinimum ranks a cut row and cuts a ranked one', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { pools, funnels, params } = payload()
    expect(funnels.happenings).toMatchObject({ pool_size: 230, pre_filtered_size: 200 })
    expect(pools.happenings.find((row) => row.target_id === 'hp_tail')).toMatchObject({
      mmr_rank: null,
      display_text: null,
      tokens_estimated: null,
    })
    const at = (id: string) =>
      rowsUnder('liftedUnderTheMinimum', 'happenings').find((row) => row.captured.target_id === id)
        ?.simulated
    expect(at('hp_tail')?.mmr_rank).toBe(161)
    expect(at('hp_tail')?.mmr_score).toBeLessThan(params.ranker.minScoreThreshold)
    expect(at('hp_gen_160')).toMatchObject({ mmr_rank: null, mmr_score: null })
    expect(edit).toEqual({ ranker: { kwBoost: 0.3 } })
  })

  it('refusedExemptRow lifts the same row under the minimum, past the bypass', () => {
    const { payload, edit } = SIM_CASES.refusedExemptRow
    const { params, pools } = payload()
    const ranker = mergeRankerParams(params.ranker, edit.ranker)
    const { traces } = replayType({ ...payload(), params: { ...params, ranker } }, 'happenings', {
      countTokens: () => 1,
    })
    const cut = new Set(
      pools.happenings.filter((row) => row.mmr_rank === null).map((row) => row.target_id),
    )
    const lifted = traces.filter((row) => row.mmrRank !== null && cut.has(row.id))
    expect(lifted.map((row) => row.id)).toEqual(['hp_tail'])
    expect(lifted[0].bypassTriggered).toBe(true)
    expect(lifted[0].mmrScore).toBeLessThan(ranker.minScoreThreshold)
  })
})

describe('the refused cases', () => {
  const refused = ANSWERING.flatMap((name) =>
    RETRIEVAL_TYPES.filter((type) => EXPECTED[name].marks[type] === 'refused').map(
      (type) => [name, type] as const,
    ),
  )

  it.each(refused)('%s: the capture cut the row of %s its edit lifts', (name, type) => {
    const { pools, funnels } = SIM_CASES[name].payload()
    expect(funnels[type].pre_filtered_size).toBe(200)
    expect(funnels[type].pool_size).toBeGreaterThan(200)
    expect(pools[type].find((row) => row.target_id.endsWith('_tail'))).toMatchObject({
      drop_reason: 'pre_filtered',
      tokens_estimated: null,
    })
  })

  it('refusedEntitiesAndHappenings keeps a seated entity match to list', () => {
    const { keyword_injections } = SIM_CASES.refusedEntitiesAndHappenings.payload()
    expect(keyword_injections.map((match) => [match.target_kind, match.seated])).toEqual([
      ['entity', true],
    ])
  })
})

describe('the captures no empty edit can simulate', () => {
  it('nullBudget refuses by the lore budget, and its repair answers', () => {
    const { payload, edit, repair } = SIM_CASES.nullBudget
    expect(payload().params.retrievalBudgets.lore).toBeNull()
    expect(payload().funnels.lore).toMatchObject({ tokens_used: null, type_budget: null })
    expect(edit).toEqual({})

    const error = thrownBy(() => simulateCapture(payload(), edit))
    expect(error).toBeInstanceOf(SimulationRefusedError)
    expect(error).toMatchObject({
      refusal: { reason: 'out-of-range', field: 'retrievalBudgets.lore' },
    })

    const repaired = simulateCapture(payload(), repair)
    expect(statusesOf(repaired)).toEqual(ALL_FAITHFUL)
    expect(movedOf(repaired)).toEqual([['lo_second', 'dropped', 'over_budget']])
    expect(repaired.types.lore).toMatchObject({ funnel: { type_budget: 150 } })
  })

  it('rowWithoutCost throws a plain error, not a refusal', () => {
    const { payload, edit } = SIM_CASES.rowWithoutCost
    expect(edit).toEqual({})
    expect(payload().pools.lore.find((row) => row.tokens_estimated === null)).toMatchObject({
      target_id: 'lo_still',
      mmr_rank: 0,
    })

    const error = thrownBy(() => simulateCapture(payload(), edit))
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(SimulationRefusedError)
    expect((error as Error).message).toContain('is ranked but carries no tokens_estimated')
  })
})
