import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  CAPTURE_FAILURE_STAGES,
  CAPTURE_VERSION,
  type DropReason,
  type ProbeCapturePayload,
} from '@/lib/db'
import {
  classifyQueryRedundancy,
  compressPayload,
  decodeCapture,
  simulateCapture,
} from '@/lib/probe'
import { decodeUtf8 } from '@/lib/probe/utf8'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { buildFixtureCapture, captureRowOf } from './build-capture'
import { CAPTURES } from './captures'

const BUILDS: Record<keyof typeof CAPTURES, readonly (() => ProbeCapturePayload)[]> = {
  light: [() => CAPTURES.light()],
  deep: [() => CAPTURES.deep()],
  scored: [() => CAPTURES.scored()],
  revived: [() => CAPTURES.revived()],
  revivedPair: [() => CAPTURES.revivedPair()],
  keyword: [() => CAPTURES.keyword()],
  firstTurn: [() => CAPTURES.firstTurn()],
  preFilterTail: [() => CAPTURES.preFilterTail()],
  fullScale: [() => CAPTURES.fullScale()],
  zeroBudget: [() => CAPTURES.zeroBudget()],
  failedAt: CAPTURE_FAILURE_STAGES.map((stage) => () => CAPTURES.failedAt(stage)),
  failedAfterRanking: [() => CAPTURES.failedAfterRanking()],
  invalidRedundancy: [() => CAPTURES.invalidRedundancy()],
  invalidCounts: [() => CAPTURES.invalidCounts()],
  // 384 and 768 rank the same number of rows over longer vectors; only a timing needs them.
  timing: [() => CAPTURES.timing(8)],
}
const EVERY = Object.entries(BUILDS).flatMap(([name, builds]) =>
  builds.map(
    (build, i) =>
      [builds.length > 1 ? `${name} ${CAPTURE_FAILURE_STAGES[i]}` : name, build] as const,
  ),
)

const unfrozenPaths = (value: unknown, path = 'payload'): string[] =>
  typeof value !== 'object' || value === null
    ? []
    : [
        ...(Object.isFrozen(value) ? [] : [path]),
        ...Object.entries(value).flatMap(([key, child]) => unfrozenPaths(child, `${path}.${key}`)),
      ]

const reopened = (payload: ProbeCapturePayload): ProbeCapturePayload =>
  decodeCapture(captureRowOf(payload)).payload

describe.each(EVERY)('%s', (_, build) => {
  it('comes back whole from storage', () => {
    const payload = build()
    expect(reopened(payload)).toEqual(payload)
  })

  it('unpacks to the text TextDecoder reads', () => {
    const bytes = gunzipSync(compressPayload(build()))
    const oracle = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    expect(decodeUtf8(bytes) === oracle).toBe(true)
  })

  it('is built once, frozen at every depth, in the current format', () => {
    const payload = build()
    expect(build()).toBe(payload)
    expect(payload.capture_version).toBe(CAPTURE_VERSION)
    expect(unfrozenPaths(payload)).toEqual([])
    expect(() => {
      payload.queries[0].text = 'written'
    }).toThrow(TypeError)
  })

  it('reproduces itself under an empty edit, or refuses one if it failed', () => {
    const payload = reopened(build())
    if (payload.failure_reason !== null) {
      expect(() => simulateCapture(payload, {})).toThrow('cannot be simulated')
      return
    }
    const { types } = simulateCapture(payload, {})
    for (const type of RETRIEVAL_TYPES) {
      const result = types[type]
      if (result.status !== 'simulated') throw new Error(`${type} was refused`)
      expect(result.faithful, type).toBe(true)
      expect(result.rows, type).toHaveLength(payload.pools[type].length)
      expect(
        result.rows
          .filter((row) => row.selectionFlip !== null || row.scoreMoved || row.dropReasonChanged)
          .map((row) => row.captured.target_id),
        type,
      ).toEqual([])
      expect(result.funnel, type).toEqual(payload.funnels[type])
    }
  })
})

const rowOf = (payload: ProbeCapturePayload, type: RetrievalType, id: string) => {
  const row = payload.pools[type].find((candidate) => candidate.target_id === id)
  if (row === undefined) throw new Error(`no ${type} row ${id}`)
  return row
}

/** `clears`: whether `mmr_score` is at or over the capture's minimum; null on a cut row. */
type Outcome = [
  id: string,
  drop: DropReason,
  bypassed: boolean,
  rank: number | null,
  clears: boolean | null,
]

const outcomesOf = (
  payload: ProbeCapturePayload,
  type: RetrievalType,
  ids: readonly string[],
): Outcome[] =>
  ids.map((id): Outcome => {
    const row = rowOf(payload, type, id)
    return [
      id,
      row.drop_reason,
      row.bypass_triggered,
      row.mmr_rank,
      row.mmr_score === null ? null : row.mmr_score >= payload.params.ranker.minScoreThreshold,
    ]
  })

function expectOutcomes(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  expected: readonly Outcome[],
): void {
  expect(
    outcomesOf(
      payload,
      type,
      expected.map(([id]) => id),
    ),
  ).toEqual(expected)
}

/** Each query's redundancy class, its reason where it has one, and the stored pair. */
const redundancies = (payload: ProbeCapturePayload) =>
  payload.queries.map((query) => {
    const found = classifyQueryRedundancy(query)
    const name = 'reason' in found ? `${found.kind}: ${found.reason}` : found.kind
    return [name, query.redundancy, query.redundancy_k]
  })
const FIXED = ['absent: fixed_slot', null, null]

const seats = (payload: ProbeCapturePayload) =>
  payload.keyword_injections.map((i) => [i.target_id, i.seated, i.priority])

describe('light and deep', () => {
  it.each(RETRIEVAL_TYPES)('seat one of the %s and drop the other', (type) => {
    const drops = CAPTURES.light().pools[type].map((row) => row.drop_reason)
    expect([...drops].sort()).toEqual(['below_threshold', 'not_dropped'])
  })

  it('hold three live queries and no emitted one', () => {
    expect(CAPTURES.light().queries.map((query) => query.text)).toEqual([
      'Aria opens the locked drawer and asks Kael what he promised Linde.',
      'Aria, Kael, The study.\nActive threads: The locked letter.\nEra: The long winter.',
      'Aria found the diary open to page seven and hid it from Kael.',
    ])
    for (const query of CAPTURES.light().queries) expect(query.token_count).toBeGreaterThan(0)
  })

  it('hold one seated keyword match and a floor of all seven sources', () => {
    const payload = CAPTURES.light()
    expect(seats(payload)).toEqual([['lo_match', true, 60]])
    expect(
      payload.structural_floor.map((row) => [row.source, row.target_kind, row.display_name]),
    ).toEqual([
      ['scene_entity', 'entity', 'Aria'],
      ['scene_entity', 'entity', 'Kael'],
      ['current_location', 'entity', 'The study'],
      ['scene_faction', 'entity', 'House Eldrin'],
      ['held_item', 'entity', 'Brass key'],
      ['held_item', 'entity', 'Sealed letter'],
      ['loose_item', 'entity', 'Oil lamp'],
      ['active_thread', 'thread', 'The locked letter'],
      ['always', 'entity', 'The archivist'],
      ['always', 'lore', 'The flood accord'],
      ['always', 'thread', 'The long debt'],
    ])
  })

  it('differ by the mode and the vectors alone', () => {
    const light = CAPTURES.light()
    const deep = CAPTURES.deep()
    expect([light.capture_mode, deep.capture_mode]).toEqual(['light', 'deep'])
    for (const type of RETRIEVAL_TYPES) {
      expect(light.pools[type].some((row) => row.vector !== undefined)).toBe(false)
      expect(deep.pools[type].every((row) => row.vector !== undefined)).toBe(true)
      expect(deep.pools[type].map(({ vector: _, ...row }) => row)).toEqual(light.pools[type])
    }
  })
})

describe('scored', () => {
  it('has Q2 absent, Q3 live and two emitted queries, one of them redundant', () => {
    const payload = CAPTURES.scored()
    expect(payload.queries.map((query) => query.text !== '')).toEqual([
      true,
      false,
      true,
      true,
      true,
    ])
    expect(redundancies(payload)).toEqual([FIXED, FIXED, FIXED, ['ok', 0.1, 10], ['warn', 0.8, 10]])
  })

  it('holds a happening for each way a score is made and a budget is missed', () => {
    const payload = CAPTURES.scored()
    expectOutcomes(payload, 'happenings', [
      ['hp_seated', 'not_dropped', false, 0, true],
      ['hp_kw', 'not_dropped', false, 1, true],
      ['hp_big', 'candidate_too_large', false, 2, true],
      ['hp_boosted', 'not_dropped', false, 3, true],
      ['hp_pinned', 'not_dropped', false, 4, true],
      ['hp_common', 'not_dropped', false, 5, true],
      ['hp_over', 'over_budget', false, 6, true],
    ])
    const row = (id: string) => rowOf(payload, 'happenings', id)
    expect(row('hp_seated')).toMatchObject({
      sims: [0.84, null, 0.79, 0.76, 0.77],
      kw_boost_value: 0,
      pin_signal: 0,
      chapter_boost_applied: false,
    })
    expect(row('hp_kw').kw_boost_value).toBe(0.1)
    expect(row('hp_pinned')).toMatchObject({ pin_signal: 0.5, chapters_old: 6 })
    expect(row('hp_common')).toMatchObject({
      common_knowledge: true,
      chapters_old: 0,
      pin_signal: 0,
      recency_factor: 1,
    })
    expect(row('hp_boosted')).toMatchObject({ chapter_boost_applied: true, chapters_old: 1 })
    expect(row('hp_big').tokens_estimated).toBeGreaterThan(
      payload.funnels.happenings.type_budget ?? Number.NaN,
    )
  })

  it('holds an entity of each kind, active and staged', () => {
    const payload = CAPTURES.scored()
    expectOutcomes(payload, 'entities', [
      ['en_character', 'not_dropped', false, 0, true],
      ['en_location', 'not_dropped', false, 1, true],
      ['en_item', 'not_dropped', false, 2, true],
      ['en_faction', 'below_threshold', false, 3, false],
    ])
    expect(
      ['en_character', 'en_location', 'en_item', 'en_faction'].map((id) => {
        const row = rowOf(payload, 'entities', id)
        return row.target_kind === 'entity' ? [row.entity_kind, row.status] : null
      }),
    ).toEqual([
      ['character', 'active'],
      ['location', 'staged'],
      ['item', 'active'],
      ['faction', 'staged'],
    ])
  })

  it('holds a lore pin of 0.29, two thread statuses and two chapters', () => {
    const payload = CAPTURES.scored()
    expectOutcomes(payload, 'lore', [
      ['lo_p29', 'not_dropped', false, 0, true],
      ['lo_plain', 'not_dropped', false, 1, true],
    ])
    expect(rowOf(payload, 'lore', 'lo_p29').pin_signal).toBe(0.29)
    expect(rowOf(payload, 'lore', 'lo_plain').pin_signal).toBe(0)
    expectOutcomes(payload, 'threads', [
      ['th_pending', 'not_dropped', false, 0, true],
      ['th_resolved', 'below_threshold', false, 1, false],
    ])
    expect(rowOf(payload, 'threads', 'th_pending')).toMatchObject({
      status: 'pending',
      chapters_old: 0,
    })
    expect(rowOf(payload, 'threads', 'th_resolved')).toMatchObject({ status: 'resolved' })
    expectOutcomes(payload, 'chapters', [
      ['ch_3', 'not_dropped', false, 0, true],
      ['ch_7', 'below_threshold', false, 1, false],
    ])
    expect(rowOf(payload, 'chapters', 'ch_3')).toMatchObject({ chapter_number: 3 })
    expect(rowOf(payload, 'chapters', 'ch_7')).toMatchObject({ chapter_number: 7 })
  })
})

describe('revived', () => {
  it('ranks its rows from a fresh one down past the minimum', () => {
    expectOutcomes(CAPTURES.revived(), 'happenings', [
      ['hp_fresh', 'not_dropped', true, 0, true],
      ['hp_mild', 'not_dropped', true, 1, true],
      ['hp_low', 'below_threshold', false, 2, false],
      ['hp_floor', 'not_dropped', true, 3, false],
      ['hp_exempt', 'not_dropped', true, 4, false],
      ['hp_oldvow', 'over_budget', true, 5, false],
      ['hp_after', 'below_threshold', false, 6, false],
    ])
    // The pool isn't stored in rank order, so a view that forgets to sort shows it.
    expect(CAPTURES.revived().pools.happenings[0].mmr_rank).not.toBe(0)
  })

  it('raises the score of hp_floor alone to the similarity over the bypass', () => {
    const payload = CAPTURES.revived()
    const floor = rowOf(payload, 'happenings', 'hp_floor')
    expect(floor.sim_blend).toBeGreaterThanOrEqual(0.86)
    expect(floor.sim_blend * floor.recency_factor).toBeLessThan(floor.sim_blend - 0.85)
    expect(floor.final_score).toBe(floor.sim_blend - 0.85)
    for (const id of ['hp_fresh', 'hp_mild', 'hp_exempt', 'hp_oldvow']) {
      const row = rowOf(payload, 'happenings', id)
      expect(row.final_score, id).toBe(row.sim_blend * row.recency_factor)
    }
  })
})

describe('revivedPair', () => {
  it('has a revived row that scores over the minimum, behind a plain one under it', () => {
    const payload = CAPTURES.revivedPair()
    expect(payload.pools.happenings).toHaveLength(2)
    expectOutcomes(payload, 'happenings', [
      ['hp_plain', 'below_threshold', false, 0, false],
      ['hp_old', 'not_dropped', true, 1, true],
    ])
    expect(rowOf(payload, 'happenings', 'hp_plain').mmr_score).toBeCloseTo(0.1425, 4)
    expect(rowOf(payload, 'happenings', 'hp_old').mmr_score).toBeCloseTo(0.3849, 4)
  })

  it('drops the same second row, over the minimum or not, when nothing bypasses it', () => {
    const payload = buildFixtureCapture({
      rows: {
        happenings: [
          { id: 'hp_first', name: 'First', sims: [0.19, 0.19, 0.19] },
          {
            id: 'hp_second',
            name: 'Second',
            sims: [0.18, 0.18, 0.18],
            vector: [-1, 0, 0, 0, 0, 0, 0, 0],
          },
        ],
      },
    })
    expectOutcomes(payload, 'happenings', [
      ['hp_first', 'below_threshold', false, 0, false],
      ['hp_second', 'below_threshold', false, 1, true],
    ])
  })
})

describe('keyword', () => {
  it('stores its matches in overflow order, which is not priority order', () => {
    const payload = CAPTURES.keyword()
    expect(payload.params.keywordRetrieval.mode).toBe('inject')
    expect(seats(payload)).toEqual([
      ['en_kw_seated', true, 40],
      ['en_kw_cut_pooled', false, 20],
      ['en_kw_cut_unpooled', false, 70],
      ['lo_kw_seated', true, 60],
      ['lo_kw_cut_unpooled', false, 30],
    ])
    expect(payload.keyword_injections.map((i) => i.terms)).toEqual([
      ['ferrywoman'],
      ['smuggler'],
      ['lighthouse'],
      ['accord'],
      ['tithe'],
    ])
  })

  it('seats four ranked entities beside the match, and ranks the pooled cut over budget', () => {
    const payload = CAPTURES.keyword()
    expectOutcomes(payload, 'entities', [
      ['en_ranked_1', 'not_dropped', false, 0, true],
      ['en_ranked_2', 'not_dropped', false, 1, true],
      ['en_ranked_3', 'not_dropped', false, 2, true],
      ['en_ranked_4', 'not_dropped', false, 3, true],
      ['en_kw_cut_pooled', 'over_budget', false, 4, true],
    ])
    expect(payload.pools.entities).toHaveLength(5)
    expect(payload.funnels.entities.selected_count).toBe(5)
    expect(payload.pools.lore.map((row) => row.target_id)).toEqual(['lo_ranked'])
  })
})

describe('the pools at their edges', () => {
  it('firstTurn has Q1 alone, a floor and nothing to rank', () => {
    const payload = CAPTURES.firstTurn()
    expect(payload.queries.map((query) => query.text !== '')).toEqual([true, false, false])
    expect(payload.structural_floor.length).toBeGreaterThan(0)
    for (const type of RETRIEVAL_TYPES) {
      expect(payload.pools[type]).toEqual([])
      expect(payload.funnels[type]).toMatchObject({ pool_size: 0, tokens_used: 0 })
      expect(payload.funnels[type].type_budget).toBeGreaterThan(0)
    }
  })

  it('preFilterTail cuts 30 of 230, hp_cutflag among them with the bypass set', () => {
    const payload = CAPTURES.preFilterTail()
    expect(payload.capture_mode).toBe('deep')
    expect(payload.funnels.happenings).toMatchObject({ pool_size: 230, pre_filtered_size: 200 })
    expectOutcomes(payload, 'happenings', [['hp_cutflag', 'pre_filtered', true, null, null]])
  })

  it('fullScale has 1,250 happenings under six live queries', () => {
    const payload = CAPTURES.fullScale()
    expect(payload.pools.happenings).toHaveLength(1250)
    expect(payload.queries.every((query) => query.text !== '')).toBe(true)
    expect(redundancies(payload)).toEqual([
      FIXED,
      FIXED,
      FIXED,
      ['ok', 0.1, 10],
      ['ok', 0.3, 10],
      ['ok', 0.3, 10],
    ])
  })

  it('zeroBudget ranks its threads and can seat none', () => {
    const payload = CAPTURES.zeroBudget()
    expect(payload.funnels.threads).toMatchObject({ pool_size: 2, type_budget: 0, tokens_used: 0 })
    expectOutcomes(payload, 'threads', [
      ['th_near', 'candidate_too_large', false, 0, true],
      ['th_far', 'below_threshold', false, 1, false],
    ])
  })

  it('zeroBudget has one emitted query, never measured', () => {
    expect(redundancies(CAPTURES.zeroBudget())).toEqual([
      FIXED,
      FIXED,
      FIXED,
      ['absent: unmeasured', null, null],
    ])
  })

  it('timing keeps 200, 200, 200, 120 and 60 rows', () => {
    const { funnels } = CAPTURES.timing(8)
    expect(RETRIEVAL_TYPES.map((type) => funnels[type].pre_filtered_size)).toEqual([
      200, 200, 200, 120, 60,
    ])
  })
})

const heldBy = (payload: ProbeCapturePayload) => ({
  model: payload.embedding_model_id !== null,
  buffer: payload.prompt_buffer_tokens > 0,
  scan: payload.scan_text !== '',
  floorRows: payload.structural_floor.length,
  queries: payload.queries.map((query) => query.text !== ''),
  redundancy: payload.queries.slice(3).map((query) => query.redundancy),
  keyword: payload.keyword_injections.map((i) => i.seated),
  ranked: RETRIEVAL_TYPES.filter((type) => (payload.funnels[type].type_budget ?? 0) > 0),
})

const NOTHING = {
  model: false,
  buffer: false,
  scan: false,
  floorRows: 0,
  queries: [false, false, false],
  redundancy: [],
  keyword: [],
  ranked: [],
}
const READ = { ...NOTHING, model: true, buffer: true, scan: true }
const FLOORED = { ...READ, floorRows: 11 }
const ASKED = { ...FLOORED, queries: [true, true, true, true, true], redundancy: [null, null] }
const MATCHED = { ...ASKED, redundancy: [0.1, 0.8], keyword: [true, false] }

describe('a failed pass', () => {
  it.each([
    ['resolve', NOTHING],
    ['pre_read', READ],
    ['sync', READ],
    ['source_load', READ],
    ['floor_queries', FLOORED],
    ['query_embed', ASKED],
    ['knn', ASKED],
    ['rank_chapters', MATCHED],
    ['happenings_pool', { ...MATCHED, ranked: ['chapters'] }],
    ['rank_all', { ...MATCHED, ranked: ['chapters'] }],
  ] as const)('at %s holds what it had reached', (stage, held) => {
    const payload = CAPTURES.failedAt(stage)
    expect(payload.failure_stage).toBe(stage)
    expect(payload.failure_reason).toBe(stage === 'resolve' ? 'init' : 'unexpected')
    expect(heldBy(payload)).toEqual(held)
  })

  it.each(['happenings_pool', 'rank_all'] as const)(
    'at %s has its chapters ranked, one seated, and zeros for the other types',
    (stage) => {
      const payload = CAPTURES.failedAt(stage)
      expect(payload.pools.chapters.some((row) => row.selected)).toBe(true)
      expect(payload.funnels.chapters).toMatchObject({ pool_size: 2, type_budget: 600 })
      for (const type of ['entities', 'lore', 'happenings', 'threads'] as const) {
        expect(payload.pools[type]).toEqual([])
        expect(payload.funnels[type]).toEqual({
          pool_size: 0,
          pre_filtered_size: 0,
          selected_count: 0,
          tokens_used: 0,
          type_budget: 0,
        })
      }
    },
  )

  it('after ranking holds all five types', () => {
    const payload = CAPTURES.failedAfterRanking()
    expect(payload.failure_stage).toBe('rank_all')
    expect(heldBy(payload).ranked).toEqual([
      'entities',
      'lore',
      'happenings',
      'threads',
      'chapters',
    ])
    for (const type of RETRIEVAL_TYPES) expect(payload.pools[type].length).toBeGreaterThan(0)
  })

  it('takes the detail it is given, whole', () => {
    const detail = 'x'.repeat(1000)
    expect(CAPTURES.failedAt('knn', detail).failure_detail).toBe(detail)
    expect(CAPTURES.failedAt('knn').failure_detail).toBe('The database is locked.')
  })
})

describe('the odd redundancy pairs', () => {
  it('invalidRedundancy has a metric on Q1 and three pairs that are no ratio over a cut', () => {
    expect(redundancies(CAPTURES.invalidRedundancy())).toEqual([
      ['invalid: fixed_slot_metric', 0.5, 10],
      FIXED,
      FIXED,
      ['invalid: incomplete_pair', 0.4, null],
      ['invalid: ratio_and_k_out_of_range', 1.2, 11],
      ['invalid: ratio_out_of_range', 1.2, 10],
    ])
  })

  it('invalidCounts has two pairs with a wrong count, and a sound one over a small corpus', () => {
    expect(redundancies(CAPTURES.invalidCounts())).toEqual([
      FIXED,
      FIXED,
      FIXED,
      ['invalid: k_out_of_range', 0.5, 11],
      ['invalid: count_mismatch', 0.5, 3],
      ['small_corpus', 0.75, 4],
    ])
  })
})
