import { describe, expect, it } from 'vitest'

import type { DropReason, ProbeCapturePayload } from '@/lib/db'
import {
  simulateCapture,
  type SimulatedRow,
  type SimulatedValues,
  type SimulationEdit,
} from '@/lib/probe'

import {
  baseRowFilters,
  filterRows,
  orderRows,
  revivedSet,
  rowKeysOf,
  rowsOf,
  shown,
  type RowFilterOption,
  type ScoreRow,
} from './score-rows'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

const idsOf = (rows: Iterable<ScoreRow>): string[] =>
  Array.from(rows, (row) => row.captured.target_id)

const happeningsOf = (payload: ProbeCapturePayload): ScoreRow[] => rowsOf(payload.pools.happenings)

const minimumOf = (payload: ProbeCapturePayload): number => payload.params.ranker.minScoreThreshold

function optionOf(id: RowFilterOption['id']): RowFilterOption {
  const option = baseRowFilters().find((candidate) => candidate.id === id)
  if (option === undefined) throw new Error(`No ${id} filter`)
  return option
}

/** What a filter lists over a capture's happenings, in the table's order. */
function listed(payload: ProbeCapturePayload, id: RowFilterOption['id']): string[] {
  const rows = orderRows(happeningsOf(payload))
  return idsOf(filterRows(rows, optionOf(id), revivedSet(rows, minimumOf(payload))))
}

function simulatedHappenings(
  payload: ProbeCapturePayload,
  edit: SimulationEdit,
): readonly SimulatedRow[] {
  const { happenings } = simulateCapture(payload, edit).types
  if (happenings.status === 'refused') throw new Error('The edit refused happenings')
  return happenings.rows
}

const VALUE_FIELDS = [
  'sim_blend',
  'recency_factor',
  'kw_boost_value',
  'bypass_triggered',
  'final_score',
  'mmr_score',
  'mmr_rank',
  'selected',
  'drop_reason',
] as const satisfies readonly (keyof SimulatedValues)[]

const valuesOf = (row: ScoreRow) => {
  const values = shown(row)
  return VALUE_FIELDS.map((field) => values[field])
}

describe('rowsOf', () => {
  it("holds the capture's own rows, not copies", () => {
    const { happenings: pool } = CAPTURES.revived().pools
    const rows = rowsOf(pool)
    expect(rows).toHaveLength(pool.length)
    for (const [index, row] of rows.entries()) expect(row.captured).toBe(pool[index])
  })
})

describe('shown', () => {
  it("hands out the capture's own values, read-only", () => {
    const [row] = happeningsOf(CAPTURES.revived())
    const values = shown(row)
    expect(values).toBe(row.captured)
    // An open capture isn't frozen as this one is: there the typecheck alone stops the write.
    expect(() => {
      // @ts-expect-error: `values` is the capture's own row.
      values.final_score = 9
    }).toThrow(TypeError)
  })
})

describe('rowKeysOf', () => {
  it('lists every row of a pool that repeats an id, each under a key of its own', () => {
    const payload = buildFixtureCapture({
      pools: { happenings: 3 },
      patch: (built) => ({
        ...built,
        pools: {
          ...built.pools,
          happenings: built.pools.happenings.map((row) => ({ ...row, target_id: 'hp_twin' })),
        },
      }),
    })
    const rows = happeningsOf(payload)
    const keys = rowKeysOf(rows)
    expect(rows.map((row) => keys.get(row))).toEqual(['hp_twin', 'hp_twin#2', 'hp_twin#3'])
    expect(new Set(orderRows(rows)).size).toBe(3)
  })

  it("keeps a key unique when another row's own id ends as a repeat's key does", () => {
    const [row] = CAPTURES.revived().pools.happenings
    const rows = rowsOf(['hp_a', 'hp_a#2', 'hp_a'].map((target_id) => ({ ...row, target_id })))
    const keys = rowKeysOf(rows)
    expect(rows.map((each) => keys.get(each))).toEqual(['hp_a', 'hp_a#2', 'hp_a#3'])
  })
})

describe('orderRows', () => {
  const BAND: Record<DropReason, number> = {
    not_dropped: 0,
    over_budget: 0,
    candidate_too_large: 0,
    below_threshold: 1,
    pre_filtered: 2,
  }

  it('lists every row of a pool past the cut once, the cut ones last and by score', () => {
    const { happenings: pool } = CAPTURES.preFilterTail().pools
    const ordered = orderRows(rowsOf(pool))
    expect(ordered).toHaveLength(230)
    expect(idsOf(ordered).sort()).toEqual(pool.map((row) => row.target_id).sort())

    const bands = ordered.map((row) => BAND[row.captured.drop_reason])
    expect(bands).toEqual([...bands].sort((a, b) => a - b))
    // By score, either band would stand in another order: diversity moves a row's rank.
    for (const band of [BAND.not_dropped, BAND.below_threshold]) {
      const ranks = ordered
        .filter((row) => BAND[row.captured.drop_reason] === band)
        .map((row) => row.captured.mmr_rank!)
      expect(ranks.length).toBeGreaterThan(1)
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b))
    }

    const cut = ordered.filter((row) => row.captured.drop_reason === 'pre_filtered')
    expect(cut).toHaveLength(30)
    const scores = cut.map((row) => row.captured.final_score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
  })

  it('puts below-threshold rows after every other ranked one, each band by rank', () => {
    const rows = happeningsOf(CAPTURES.revived())
    const expected = [
      'hp_fresh',
      'hp_mild',
      'hp_floor',
      'hp_exempt',
      'hp_oldvow',
      'hp_low',
      'hp_after',
    ]
    expect(idsOf(orderRows(rows))).toEqual(expected)
    expect(idsOf(orderRows([...rows].reverse()))).toEqual(expected)
  })

  it('keeps cut rows of one score in the order they came', () => {
    const cut = CAPTURES.preFilterTail().pools.happenings.find(
      (row) => row.drop_reason === 'pre_filtered',
    )
    if (cut === undefined) throw new Error('preFilterTail() cut no row')
    const rows = rowsOf([
      { ...cut, target_id: 'hp_1' },
      { ...cut, target_id: 'hp_2' },
      { ...cut, target_id: 'hp_3', final_score: cut.final_score + 1 },
      { ...cut, target_id: 'hp_4' },
    ])
    expect(idsOf(orderRows(rows))).toEqual(['hp_3', 'hp_1', 'hp_2', 'hp_4'])
  })

  it('returns a new array and leaves the one it was handed alone', () => {
    const rows = Object.freeze(happeningsOf(CAPTURES.revived()).reverse())
    const before = idsOf(rows)
    expect(orderRows(rows)).not.toBe(rows)
    expect(idsOf(rows)).toEqual(before)
  })
})

describe('revivedSet', () => {
  it('holds the bypassed rows behind the first one under the minimum, whatever the budget did', () => {
    const payload = CAPTURES.revived()
    const rows = happeningsOf(payload)
    const expected = ['hp_floor', 'hp_exempt', 'hp_oldvow']
    expect(idsOf(revivedSet(rows, minimumOf(payload)))).toEqual(expected)
    expect(idsOf(revivedSet([...rows].reverse(), minimumOf(payload)))).toEqual(expected)
  })

  it('counts from the first row of any kind under the minimum, not the first bypassed one', () => {
    const payload = CAPTURES.revivedPair()
    expect(idsOf(revivedSet(happeningsOf(payload), minimumOf(payload)))).toEqual(['hp_old'])
  })

  it('never holds a row cut before ranking, whatever its flag', () => {
    const payload = CAPTURES.preFilterTail()
    const rows = happeningsOf(payload)
    const flagged = rows.find((row) => row.captured.target_id === 'hp_cutflag')
    expect(flagged?.captured).toMatchObject({ bypass_triggered: true, mmr_rank: null })
    for (const minimum of [minimumOf(payload), 1]) {
      expect(idsOf(revivedSet(rows, minimum))).not.toContain('hp_cutflag')
    }
  })

  it('follows the minimum it is handed', () => {
    const rows = happeningsOf(CAPTURES.revived())
    expect(idsOf(revivedSet(rows, 0))).toEqual([])
    // No row reaches 1 after the diversity step, so every bypassed row needs its exemption.
    expect(idsOf(revivedSet(rows, 1))).toEqual([
      'hp_fresh',
      'hp_mild',
      'hp_floor',
      'hp_exempt',
      'hp_oldvow',
    ])
  })
})

describe('baseRowFilters', () => {
  it('offers All, Seated, Dropped and Revived, in that order', () => {
    expect(baseRowFilters().map(({ id, label }) => [id, label])).toEqual([
      ['all', 'All'],
      ['seated', 'Seated'],
      ['dropped', 'Dropped'],
      ['revived', 'Revived'],
    ])
    for (const { emptyText } of baseRowFilters()) {
      expect(emptyText).toBe('No rows match this filter.')
    }
  })

  it.each<[RowFilterOption['id'], string[]]>([
    ['all', ['hp_fresh', 'hp_mild', 'hp_floor', 'hp_exempt', 'hp_oldvow', 'hp_low', 'hp_after']],
    ['seated', ['hp_fresh', 'hp_mild', 'hp_floor', 'hp_exempt']],
    ['dropped', ['hp_oldvow', 'hp_low', 'hp_after']],
    ['revived', ['hp_floor', 'hp_exempt', 'hp_oldvow']],
  ])('lists the %s rows in the order they came', (id, expected) => {
    expect(listed(CAPTURES.revived(), id)).toEqual(expected)
  })

  it('puts every row that is not seated under Dropped, the cut ones included', () => {
    const payload = CAPTURES.preFilterTail()
    const seated = payload.pools.happenings
      .filter((row) => row.selected)
      .map((row) => row.target_id)
    expect(seated.length).toBeGreaterThan(0)
    expect(listed(payload, 'seated').sort()).toEqual([...seated].sort())
    const dropped = listed(payload, 'dropped')
    expect(dropped).toHaveLength(230 - seated.length)
    expect(dropped.filter((id) => seated.includes(id))).toEqual([])
  })
})

/** Each row under the values of its mirror in the pool, so a read of the wrong side shows. */
const mirrored = (pool: ProbeCapturePayload['pools']['happenings']): SimulatedRow[] =>
  pool.map((captured, i) => ({
    captured,
    simulated: pool[pool.length - 1 - i],
    selectionFlip: null,
    scoreMoved: true,
    dropReasonChanged: true,
    bypassChanged: true,
  }))

describe('a simulated row', () => {
  it.each<[string, () => ProbeCapturePayload]>([
    ['a capture with revived rows', () => CAPTURES.revived()],
    ['a deep capture with a cut tail', () => CAPTURES.preFilterTail()],
  ])('reads as the captured one after an empty edit of %s', (_label, capture) => {
    const payload = capture()
    const plain = happeningsOf(payload)
    const simulated = simulatedHappenings(payload, {})
    const [plainRevived, simulatedRevived] = [plain, simulated].map((rows) =>
      revivedSet(rows, minimumOf(payload)),
    )
    expect(simulated.map(valuesOf)).toEqual(plain.map(valuesOf))
    expect(idsOf(orderRows(simulated))).toEqual(idsOf(orderRows(plain)))
    expect(idsOf(simulatedRevived)).toEqual(idsOf(plainRevived))
    for (const option of baseRowFilters()) {
      expect(idsOf(filterRows(simulated, option, simulatedRevived))).toEqual(
        idsOf(filterRows(plain, option, plainRevived)),
      )
    }
  })

  it('shows the result an edit gave it, not the captured one', () => {
    const rows = simulatedHappenings(CAPTURES.revived(), { budgets: { happenings: 1 } })
    expect(
      Object.fromEntries(rows.map((row) => [row.captured.target_id, shown(row).drop_reason])),
    ).toEqual({
      hp_fresh: 'candidate_too_large',
      hp_mild: 'candidate_too_large',
      hp_low: 'below_threshold',
      hp_floor: 'candidate_too_large',
      hp_exempt: 'candidate_too_large',
      hp_oldvow: 'candidate_too_large',
      hp_after: 'below_threshold',
    })
    expect(filterRows(rows, optionOf('seated'), new Set())).toEqual([])
    expect(filterRows(rows, optionOf('dropped'), new Set())).toHaveLength(7)
    const fresh = rows.find((row) => row.captured.target_id === 'hp_fresh')
    expect(fresh?.captured.drop_reason).toBe('not_dropped')
  })

  it('is ordered and revived by its simulated values, not the captured ones', () => {
    const rows = mirrored(CAPTURES.revived().pools.happenings)
    expect(idsOf(orderRows(rows))).toEqual([
      'hp_exempt',
      'hp_oldvow',
      'hp_after',
      'hp_fresh',
      'hp_mild',
      'hp_low',
      'hp_floor',
    ])
    expect(idsOf(revivedSet(rows, 0.15))).toEqual(['hp_after', 'hp_fresh', 'hp_mild'])
  })

  it('is ordered by its simulated score when the edit cuts it', () => {
    const cut = CAPTURES.preFilterTail().pools.happenings.find(
      (row) => row.drop_reason === 'pre_filtered',
    )
    if (cut === undefined) throw new Error('preFilterTail() cut no row')
    const rows = mirrored([
      { ...cut, target_id: 'hp_a', final_score: 0.2 },
      { ...cut, target_id: 'hp_b', final_score: 0.1 },
    ])
    expect(idsOf(orderRows(rows))).toEqual(['hp_b', 'hp_a'])
  })

  it('moves up among the ranked ones when an edit lifts it over the threshold', () => {
    const rows = simulatedHappenings(CAPTURES.revived(), { ranker: { minScoreThreshold: 0 } })
    expect(idsOf(orderRows(rows))).toEqual([
      'hp_fresh',
      'hp_mild',
      'hp_low',
      'hp_floor',
      'hp_exempt',
      'hp_oldvow',
      'hp_after',
    ])
  })

  it('takes the band its edited result gives it, over the pre-filter either way', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const rows = simulatedHappenings(payload(), edit)
    const ordered = orderRows(rows)
    const place = (id: string) => ordered.findIndex((row) => row.captured.target_id === id)
    const firstCut = ordered.findIndex((row) => shown(row).drop_reason === 'pre_filtered')
    expect(ordered).toHaveLength(230)
    expect(firstCut).toBe(200)
    expect(place('hp_tail')).toBe(shown(ordered[place('hp_tail')]).mmr_rank)
    expect(place('hp_tail')).toBe(161)
    expect(place('hp_gen_160')).toBe(200)
    expect(idsOf(revivedSet(rows, minimumOf(payload())))).toEqual([])
  })

  it('is revived by a bypass only the edit gave it', () => {
    const payload = CAPTURES.deep()
    const rows = simulatedHappenings(payload, {
      ranker: { tauRevive: 0.6, minScoreThreshold: 0.6 },
    })
    expect(idsOf(revivedSet(rows, 0.6))).toEqual(['hp_near'])
    expect(idsOf(revivedSet(happeningsOf(payload), 0.6))).toEqual([])
  })
})
