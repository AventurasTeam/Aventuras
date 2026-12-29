import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulatedRow, SimulationEdit } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { outcomeOf, type SimulatedOutcome } from './outcome'
import {
  diffCounts,
  inexactTypes,
  rankMoved,
  rowChanges,
  shownScoreMoved,
  type RowChange,
} from './row-change'
import { formatScore } from '../../format'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { revivedSet, rowsOf, type ScoreRow } from '../sections/score-rows'

type CaseName = keyof typeof SIM_CASES
type Compared = { payload: ProbeCapturePayload; outcome: SimulatedOutcome }
type Marked = { row: SimulatedRow; change: RowChange | null }

function compare(payload: ProbeCapturePayload, edit: SimulationEdit): Compared {
  const outcome = outcomeOf(payload, edit)
  if (outcome.kind !== 'result') throw new Error(`The edit gave no result: ${outcome.kind}`)
  return { payload, outcome }
}

const compareCase = (name: CaseName): Compared =>
  compare(SIM_CASES[name].payload(), SIM_CASES[name].edit)

const minimumOf = ({ payload, outcome }: Compared) => ({
  captured: payload.params.ranker.minScoreThreshold,
  simulated: outcome.ranker.minScoreThreshold,
})

function rowsIn({ outcome }: Compared, type: RetrievalType): readonly SimulatedRow[] {
  const simulation = outcome.result.types[type]
  return simulation.status === 'refused' ? [] : simulation.rows
}

/** Every row of every simulated type, each under its own type's predicate. */
function marked(compared: Compared): Marked[] {
  return RETRIEVAL_TYPES.flatMap((type) => {
    const rows = rowsIn(compared, type)
    const change = rowChanges(rows, minimumOf(compared))
    return rows.map((row): Marked => ({ row, change: change(row) }))
  })
}

const idsOf = (rows: readonly Marked[]): string[] => rows.map(({ row }) => row.captured.target_id)

const idsUnder = (rows: readonly Marked[], change: RowChange): string[] =>
  idsOf(rows.filter((each) => each.change === change))

const revivedIds = (rows: readonly ScoreRow[], minimum: number): string[] =>
  Array.from(revivedSet(rows, minimum), (row) => row.captured.target_id)

const sameResult = ({ row }: Marked): boolean =>
  row.captured.drop_reason === row.simulated.drop_reason

/** One happening close to every query: diversity alone takes it over or under the minimum. */
const loneAt = (lambdaDiv: number): ProbeCapturePayload =>
  buildFixtureCapture({
    mode: 'deep',
    ranker: { lambdaDiv },
    rows: { happenings: [{ id: 'hp_lone', name: 'The drawer opened', sims: [0.95, 0.95, 0.95] }] },
  })

describe('rowChanges', () => {
  it('marks a row the edit seats', () => {
    const rows = marked(compareCase('raiseOne'))
    const seated = rows.filter(({ row }) => !row.captured.selected && row.simulated.selected)
    expect(seated.length).toBeGreaterThan(0)
    expect(idsUnder(rows, 'seated')).toEqual(idsOf(seated))
  })

  it('marks a row the edit drops', () => {
    const rows = marked(compareCase('dropTwo'))
    const dropped = rows.filter(({ row }) => row.captured.selected && !row.simulated.selected)
    expect(dropped).toHaveLength(2)
    expect(idsUnder(rows, 'dropped')).toEqual(idsOf(dropped))
  })

  it('marks a row whose result changed and whose seat did not', () => {
    const rows = marked(compare(CAPTURES.revived(), { budgets: { happenings: 1 } }))
    expect(idsUnder(rows, 'changed')).toEqual(['hp_oldvow'])
    const oldVow = rows.find(({ row }) => row.captured.target_id === 'hp_oldvow')
    expect(oldVow?.row.captured.drop_reason).toBe('over_budget')
    expect(oldVow?.row.simulated.drop_reason).toBe('candidate_too_large')
  })

  it('marks a row whose shown score went up or down', () => {
    const rows = marked(compareCase('scoreMoves'))
    const moved = rows.filter(
      ({ row }) => formatScore(row.captured.final_score) !== formatScore(row.simulated.final_score),
    )
    const rises = ({ row }: Marked) => row.simulated.final_score > row.captured.final_score
    expect(moved.some(rises)).toBe(true)
    expect(moved.every(rises)).toBe(false)
    expect(idsOf(moved.filter(({ change }) => change === null))).toEqual([])

    const kept = moved.filter(sameResult)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.map(({ change }) => change)).toEqual(kept.map(() => 'changed'))
  })

  it('marks no row whose score moved by too little to show', () => {
    const payload = CAPTURES.deep()
    const action = payload.params.ranker.weights.action + 1e-6
    const rows = marked(compare(payload, { ranker: { weights: { action } } }))
    const moved = rows.filter(({ row }) => row.captured.final_score !== row.simulated.final_score)
    expect(moved.length).toBeGreaterThan(0)
    expect(moved.every(({ row }) => row.scoreMoved)).toBe(true)
    expect(idsOf(rows.filter(({ change }) => change !== null))).toEqual([])
  })

  it('marks a row the edit ranks and the one it cuts for it', () => {
    const rows = marked(compareCase('liftedUnderTheMinimum'))
    expect(rows.filter(({ change }) => change !== null).map(({ row }) => row)).toMatchObject([
      { captured: { target_id: 'hp_tail', mmr_rank: null }, simulated: { mmr_rank: 161 } },
      { captured: { target_id: 'hp_gen_160', mmr_rank: 196 }, simulated: { mmr_rank: null } },
    ])
    expect(idsUnder(rows, 'changed')).toEqual(['hp_tail', 'hp_gen_160'])
    // Its score as shown is the captured one: the result alone makes it a change.
    const pushed = rows.find(({ row }) => row.captured.target_id === 'hp_gen_160')
    expect(pushed && shownScoreMoved(pushed.row)).toBe(false)
  })

  it('marks a seated row the edit cuts as dropped', () => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      ranker: { preFilterTopN: 2 },
      rows: {
        happenings: [
          { id: 'hp_first', name: 'The gate held', sims: [0.9, 0.9, 0.9], commonKnowledge: true },
          { id: 'hp_pushed', name: 'The bell rang', sims: [0.5, 0.5, 0.5] },
          { id: 'hp_lifted', name: 'The oath', sims: [0.1, 0.1, 0.1], keywordHit: true },
        ],
      },
    })
    const rows = marked(compare(payload, { ranker: { kwBoost: 0.45, minScoreThreshold: 0.5 } }))
    expect(rows.map(({ row, change }) => [row.simulated.drop_reason, change])).toEqual([
      ['not_dropped', null],
      ['pre_filtered', 'dropped'],
      ['below_threshold', 'changed'],
    ])
  })

  it('marks no row whose rank alone moved', () => {
    const rows = marked(compareCase('rankOnly'))
    const moved = rows.filter((each) => rankMoved(each.row) && sameResult(each))
    expect(moved.length).toBeGreaterThan(0)
    expect(idsOf(moved.filter(({ change }) => change !== null))).toEqual([])
    expect(idsUnder(rows, 'changed')).toEqual([])
  })

  it('marks a row whose revival mark changed with the same result', () => {
    const compared = compareCase('thresholdRevives')
    const minimum = minimumOf(compared)
    const before = RETRIEVAL_TYPES.flatMap((type) =>
      revivedIds(rowsOf(compared.payload.pools[type]), minimum.captured),
    )
    const after = RETRIEVAL_TYPES.flatMap((type) =>
      revivedIds(rowsIn(compared, type), minimum.simulated),
    )
    const remarked = marked(compared).filter((each) => {
      const id = each.row.captured.target_id
      return sameResult(each) && before.includes(id) !== after.includes(id)
    })
    expect(remarked.length).toBeGreaterThan(0)
    expect(remarked.map(({ change }) => change)).toEqual(remarked.map(() => 'changed'))
  })

  // Diversity moves the row's score after ranking over or under the minimum and nothing else on it,
  // so a captured set worked from the simulated values would find no difference.
  it.each<[string, number, number]>([
    ['the result alone', 0.75, 0.1],
    ['the capture alone', 0.1, 0.75],
  ])('marks a row revived in %s', (_label, captured, edited) => {
    const payload = loneAt(captured)
    const [lone, ...others] = marked(compare(payload, { ranker: { lambdaDiv: edited } }))
    expect(others).toEqual([])
    expect(lone.row.captured.drop_reason).toBe('not_dropped')
    expect(lone.row.simulated.drop_reason).toBe('not_dropped')
    expect(shownScoreMoved(lone.row)).toBe(false)
    expect(rankMoved(lone.row)).toBe(false)
    expect(lone.change).toBe('changed')
  })

  // Under its own minimum on each side the row is revived on neither.
  it('reads each side under its own minimum', () => {
    const { payload, outcome } = compare(loneAt(0.75), {
      ranker: { lambdaDiv: 0.1, minScoreThreshold: 0.05 },
    })
    expect(diffCounts(payload, outcome)).toEqual({ seated: 0, dropped: 0, changed: 0 })
  })

  it("marks none of the capture's own rows", () => {
    const { pools, params } = CAPTURES.revived()
    const rows = rowsOf(pools.happenings)
    const { minScoreThreshold } = params.ranker
    // Two minimums that revive different rows, so a set compared for a plain row would show.
    const change = rowChanges(rows, { captured: minScoreThreshold, simulated: 1 })
    expect(rows.map(change)).toEqual(rows.map(() => null))
    expect(rows.some(rankMoved)).toBe(false)
    expect(rows.some(shownScoreMoved)).toBe(false)
  })
})

describe('rankMoved', () => {
  it('is true under a diversity edit and never under a light one', () => {
    expect(marked(compareCase('rankOnly')).some(({ row }) => rankMoved(row))).toBe(true)
    expect(marked(compareCase('dropTwo')).some(({ row }) => rankMoved(row))).toBe(false)
  })
})

describe('diffCounts', () => {
  const NO_CHANGE = { seated: 0, dropped: 0, changed: 0 }

  it('counts the rows the predicate marks', () => {
    const compared = compareCase('dropTwo')
    const counts = diffCounts(compared.payload, compared.outcome)
    expect(counts).toEqual({ seated: 0, dropped: 2, changed: 0 })
    const changes = marked(compared).filter(({ change }) => change !== null)
    expect(changes).toHaveLength(counts.seated + counts.dropped + counts.changed)
  })

  it('counts a changed result beside the dropped rows', () => {
    const { payload, outcome } = compare(CAPTURES.revived(), { budgets: { happenings: 1 } })
    expect(diffCounts(payload, outcome)).toEqual({ seated: 0, dropped: 4, changed: 1 })
  })

  it("counts an approximate type's rows", () => {
    const { payload, outcome } = compare(CAPTURES.keyword(), { budgets: { entities: 1 } })
    expect(inexactTypes(outcome).approximate).toContain('entities')
    const seated = payload.pools.entities.filter((row) => row.selected)
    expect(seated.length).toBeGreaterThan(0)
    expect(diffCounts(payload, outcome).dropped).toBe(seated.length)
  })

  it('counts the types past a refused one', () => {
    const { payload, outcome } = compare(SIM_CASES.refusedOne.payload(), {
      ranker: { kwBoost: 1 },
      budgets: { threads: 1 },
    })
    expect(inexactTypes(outcome).refused).toEqual(['happenings'])
    expect(diffCounts(payload, outcome)).toEqual({ seated: 1, dropped: 1, changed: 0 })
  })

  it('counts nothing with every type refused', () => {
    const { payload, outcome } = compareCase('refusedAll')
    expect(diffCounts(payload, outcome)).toEqual(NO_CHANGE)
    expect(inexactTypes(outcome)).toEqual({ approximate: [], refused: RETRIEVAL_TYPES })
  })

  const WITH_A_RESULT = (Object.keys(SIM_CASES) as CaseName[]).filter(
    (name) => name !== 'nullBudget' && name !== 'rowWithoutCost',
  )
  it.each(WITH_A_RESULT)('counts nothing over %s under an empty edit', (name) => {
    const { payload, outcome } = compare(SIM_CASES[name].payload(), {})
    expect(diffCounts(payload, outcome)).toEqual(NO_CHANGE)
  })

  it.each(WITH_A_RESULT)('counts every marked row of %s', (name) => {
    const compared = compareCase(name)
    const rows = marked(compared)
    expect(diffCounts(compared.payload, compared.outcome)).toEqual({
      seated: idsUnder(rows, 'seated').length,
      dropped: idsUnder(rows, 'dropped').length,
      changed: idsUnder(rows, 'changed').length,
    })
  })

  // Literals, so that a fault shared with the helpers above can't hide: rows in all five types,
  // a seat beside a refused type, and a mark that only the two minimums make.
  it.each<[CaseName, number, number, number]>([
    ['scoreMoves', 1, 1, 10],
    ['refusedOne', 1, 0, 0],
    ['liftedUnderTheMinimum', 0, 0, 2],
    ['thresholdRevives', 0, 0, 1],
  ])('counts %s as %i seated, %i dropped, %i changed', (name, seated, dropped, changed) => {
    const { payload, outcome } = compareCase(name)
    expect(diffCounts(payload, outcome)).toEqual({ seated, dropped, changed })
  })
})

describe('inexactTypes', () => {
  it.each<[CaseName, readonly RetrievalType[], readonly RetrievalType[]]>([
    ['dropTwo', [], []],
    ['threeMarked', ['entities', 'lore', 'happenings'], []],
    ['refusedChapters', ['happenings'], ['chapters']],
    ['refusedChaptersAndHappenings', [], ['happenings', 'chapters']],
  ])('reads %s', (name, approximate, refused) => {
    expect(inexactTypes(compareCase(name).outcome)).toEqual({ approximate, refused })
  })
})
