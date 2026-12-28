import { describe, expect, it } from 'vitest'

import {
  CAPTURE_FAILURE_STAGES,
  type CaptureFailureStage,
  type ProbeCapturePayload,
} from '@/lib/db'

import { queriesModel, type FixedBlock } from './queries-model'
import {
  buildFixtureCapture,
  type CaptureBuildOptions,
  type FixtureRow,
} from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const NO_POOLS = { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 } as const
const HISTORY = "House Eldrin's history and its sigil"
const READERS = 'who else has read the diary'

/** Q1, no Q2, Q3 and two Q4s, over no row unless told otherwise. */
const asked = (over: CaptureBuildOptions = {}): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: {
      digest: false,
      summary: true,
      emitted: [
        { text: HISTORY, redundancy: 0.1, redundancyK: 10 },
        { text: READERS, redundancy: 0.8, redundancyK: 10 },
      ],
    },
    ...over,
  })

/** Q1 alone, over the rows given. */
const askedOnce = (rows: CaptureBuildOptions['rows']): ProbeCapturePayload =>
  asked({ queries: { digest: false, summary: false, emitted: [] }, rows })

const row = (id: string, name: string, sims: FixtureRow['sims']): FixtureRow => ({ id, name, sims })

/** Each live query's best row is in another pool. */
const ROWS: CaptureBuildOptions['rows'] = {
  entities: [row('en_vael', 'Vael', [0.3, null, 0.2, 0.1, 0.1])],
  lore: [row('lo_eldrin', 'House Eldrin succession', [0.4, null, 0.3, 0.88, 0.2])],
  happenings: [row('hp_vow', "Linde's vow", [0.92, null, 0.5, 0.4, 0.3])],
  threads: [row('th_sender', 'Who sent the letter', [0.2, null, 0.81, 0.1, 0.1])],
  chapters: [row('ch_road', 'The long road', [0.1, null, 0.1, 0.2, 0.85])],
}

function live(block: FixedBlock) {
  if (block.state !== 'live') throw new Error(`${block.slot} is ${block.state}`)
  return block
}

const bestOfAction = (payload: ProbeCapturePayload) => live(queriesModel(payload).fixed[0]).best

describe('the fixed slots', () => {
  it('keeps all three in place, a live one with its text and tokens and an absent one bare', () => {
    const payload = asked({ rows: ROWS })
    const [action, digest, summary] = queriesModel(payload).fixed
    expect(live(action)).toMatchObject({
      slot: 'action',
      heading: 'User action',
      text: payload.queries[0].text,
      tokens: payload.queries[0].token_count,
      note: null,
      redundancy: null,
    })
    expect(digest).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state: 'absent',
      redundancy: null,
    })
    expect(live(summary)).toMatchObject({
      slot: 'summary',
      heading: 'Last summary',
      text: payload.queries[2].text,
      tokens: payload.queries[2].token_count,
      note: 'from the previous reply',
      redundancy: null,
    })
  })

  // No "built from" note: no field records which parts fed the digest.
  it('words a live digest with its own column and no note', () => {
    const digestRows = { lore: [row('lo_a', 'The bell rite', [0.1, 0.77, 0.2])] }
    const payload = asked({
      queries: { digest: true, summary: true, emitted: [] },
      rows: digestRows,
    })
    expect(live(queriesModel(payload).fixed[1])).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state: 'live',
      text: payload.queries[1].text,
      tokens: payload.queries[1].token_count,
      best: { kind: 'match', similarity: 0.77, name: 'The bell rite' },
      note: null,
      redundancy: null,
    })
  })

  it('has the same three slots over the scored capture, whose Q2 is absent', () => {
    const { fixed, emitted } = queriesModel(CAPTURES.scored())
    expect(fixed.map(({ slot, state }) => [slot, state])).toEqual([
      ['action', 'live'],
      ['digest', 'absent'],
      ['summary', 'live'],
    ])
    expect(emitted.count).toBe(2)
  })

  it('finds a slot by its source, and reads its similarities where it is stored', () => {
    const payload = asked({
      rows: ROWS,
      patch: (captured) => {
        const [first, second, third, ...rest] = captured.queries
        return { ...captured, queries: [third, second, first, ...rest] }
      },
    })
    expect(live(queriesModel(payload).fixed[0])).toMatchObject({
      text: payload.queries[2].text,
      best: { kind: 'match', similarity: 0.81, name: 'Who sent the letter' },
    })
  })
})

describe('the emitted queries', () => {
  it('numbers them among themselves and keeps the index they are stored at', () => {
    const payload = asked({ rows: ROWS })
    const { emitted } = queriesModel(payload)
    expect(emitted).toMatchObject({
      heading: 'Asked for by the last reply',
      state: 'live',
      count: 2,
      max: 3,
      tokens: payload.queries[3].token_count + payload.queries[4].token_count,
    })
    expect(emitted.queries.map(({ ordinal, index, text }) => [ordinal, index, text])).toEqual([
      [1, 3, HISTORY],
      [2, 4, READERS],
    ])
    expect(emitted.queries.map((query) => query.tokens)).toEqual([
      payload.queries[3].token_count,
      payload.queries[4].token_count,
    ])
  })

  it('is absent with none stored', () => {
    const { emitted } = queriesModel(askedOnce({}))
    expect(emitted).toMatchObject({ state: 'absent', count: 0, max: 3, tokens: 0, queries: [] })
  })
})

describe('best match', () => {
  it('is the largest similarity over all five pools, with its row', () => {
    const { fixed, emitted } = queriesModel(asked({ rows: ROWS }))
    expect(live(fixed[0]).best).toEqual({ kind: 'match', similarity: 0.92, name: "Linde's vow" })
    expect(live(fixed[2]).best).toEqual({
      kind: 'match',
      similarity: 0.81,
      name: 'Who sent the letter',
    })
    expect(emitted.queries.map((query) => query.best)).toEqual([
      { kind: 'match', similarity: 0.88, name: 'House Eldrin succession' },
      { kind: 'match', similarity: 0.85, name: 'The long road' },
    ])
  })

  it('gives a tie to the earlier type, then to the earlier row', () => {
    const across = askedOnce({
      entities: [row('en_vael', 'Vael', [0.9, null, null])],
      chapters: [row('ch_road', 'The long road', [0.9, null, null])],
    })
    expect(bestOfAction(across)).toEqual({ kind: 'match', similarity: 0.9, name: 'Vael' })

    const within = askedOnce({
      lore: [
        row('lo_a', 'The bell rite', [0.9, null, null]),
        row('lo_b', 'The old tongue', [0.9, null, null]),
      ],
    })
    expect(bestOfAction(within)).toEqual({
      kind: 'match',
      similarity: 0.9,
      name: within.pools.lore[0].display_name,
    })
  })

  it('is the largest of an all-negative column, not 0', () => {
    const payload = askedOnce({
      lore: [
        row('lo_a', 'The bell rite', [-0.3, null, null]),
        row('lo_b', 'The old tongue', [-0.12, null, null]),
      ],
    })
    expect(bestOfAction(payload)).toEqual({
      kind: 'match',
      similarity: -0.12,
      name: 'The old tongue',
    })
  })

  it('is none when the query scored no row', () => {
    const payload = askedOnce({ lore: [row('lo_a', 'The bell rite', [null, null, null])] })
    expect(payload.queries[0].text).not.toBe('')
    expect(bestOfAction(payload)).toEqual({ kind: 'none' })
  })

  it('says there was nothing to rank over five empty pools', () => {
    expect(bestOfAction(CAPTURES.firstTurn())).toEqual({ kind: 'nothingToRank' })
  })

  it("isn't given over chapters alone, when the other four pools weren't captured", () => {
    const payload = CAPTURES.failedAt('happenings_pool')
    expect(payload.pools.chapters.length).toBeGreaterThan(0)
    expect(bestOfAction(payload)).toEqual({ kind: 'notCaptured' })
  })

  it('is given once all five were ranked, failed or not', () => {
    expect(bestOfAction(CAPTURES.failedAfterRanking())).toEqual({
      kind: 'match',
      similarity: 0.72,
      name: 'Vael',
    })
  })

  it('is given though a type was ranked over nothing on a budget of 0', () => {
    const payload = buildFixtureCapture({
      pools: { entities: 0, happenings: 0, threads: 0, chapters: 0 },
      rows: { lore: [{ id: 'lo_a', name: 'Harbour bells', sims: [0.6, 0.5, 0.4] }] },
      budgets: { threads: 0, chapters: 0 },
      failure: {
        stage: 'rank_all',
        reason: 'unexpected',
        detail: 'The database is locked.',
        afterRanking: true,
      },
    })
    expect(bestOfAction(payload)).toEqual({ kind: 'match', similarity: 0.6, name: 'Harbour bells' })
  })
})

const EARLY = 'redundancy not measured · capture failed before KNN completed'
const NO_HITS = 'redundancy not measured · no floor-seatable hits'

/** What a slot with no text is, and what an unmeasured Q4 says, by the stage that failed. */
const BY_STAGE: readonly (readonly [CaptureFailureStage, 'notBuilt' | 'absent', string])[] = [
  ['resolve', 'notBuilt', EARLY],
  ['pre_read', 'notBuilt', EARLY],
  ['sync', 'notBuilt', EARLY],
  ['source_load', 'notBuilt', EARLY],
  ['floor_queries', 'notBuilt', EARLY],
  ['query_embed', 'absent', EARLY],
  ['knn', 'absent', EARLY],
  ['rank_chapters', 'absent', NO_HITS],
  ['happenings_pool', 'absent', NO_HITS],
  ['rank_all', 'absent', NO_HITS],
]

/** Any capture, as if its pass had failed at `stage`: the stage alone picks the words. */
const failedAs =
  (stage: CaptureFailureStage) =>
  (payload: ProbeCapturePayload): ProbeCapturePayload => ({
    ...payload,
    failure_reason: 'unexpected',
    failure_stage: stage,
    failure_detail: 'SQLITE_BUSY: database is locked',
  })

describe('a failed capture', () => {
  it('has every stage written out here', () => {
    expect(BY_STAGE.map(([stage]) => stage)).toEqual([...CAPTURE_FAILURE_STAGES])
  })

  // No pass stores a Q4 beside an early failure, so each is made here.
  it.each(BY_STAGE)('at %s reads a slot with no text as %s', (stage, state, unmeasured) => {
    const patch = failedAs(stage)
    const queries = { digest: false, summary: true, emitted: [{ text: READERS }] }
    const model = queriesModel(asked({ queries, patch }))
    expect(model.fixed[1]).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state,
      redundancy: null,
    })
    expect(model.emitted.queries[0].redundancy).toEqual({ tone: 'muted', text: unmeasured })

    const none = queriesModel(asked({ queries: { ...queries, emitted: [] }, patch }))
    expect(none.emitted.state).toBe(state)
  })

  it('built no slot at floor & queries', () => {
    const { fixed, emitted } = queriesModel(CAPTURES.failedAt('floor_queries'))
    expect([...fixed, emitted].map((block) => block.state)).toEqual([
      'notBuilt',
      'notBuilt',
      'notBuilt',
      'notBuilt',
    ])
  })
})

type Pair = readonly [redundancy: number | null, k: number | null]

/** A redundancy pair on the query at `index`, as stored: no writer makes most of these. */
const withPair = (index: number, [redundancy, k]: Pair): ProbeCapturePayload =>
  asked({
    queries: { digest: true, summary: true, emitted: [{ text: READERS }] },
    patch: (payload) => ({
      ...payload,
      queries: payload.queries.map((query, at) =>
        at === index ? { ...query, redundancy, redundancy_k: k } : query,
      ),
    }),
  })

const lineOfQ4 = (pair: Pair) => queriesModel(withPair(3, pair)).emitted.queries[0].redundancy

describe('the redundancy line', () => {
  it.each<[string, Pair, 'muted' | 'warning', string]>([
    ['ok', [0.1, 10], 'muted', 'redundancy 0.10 · 1 of 10 top-K already seated'],
    ['ok at 0', [0, 10], 'muted', 'redundancy 0.00 · 0 of 10 top-K already seated'],
    ['ok over 7', [3 / 7, 7], 'muted', 'redundancy 0.43 · 3 of 7 top-K already seated'],
    [
      'a warning',
      [0.8, 10],
      'warning',
      'redundancy 0.80 · 8 of 10 top-K already seated — spent weight on rows the turn already had',
    ],
    [
      'a warning at the threshold',
      [0.6, 5],
      'warning',
      'redundancy 0.60 · 3 of 5 top-K already seated — spent weight on rows the turn already had',
    ],
  ])('words %s', (_, pair, tone, text) => {
    expect(lineOfQ4(pair)).toEqual({ tone, text })
  })

  it('prints the raw values of each invalid pair, with its reason', () => {
    const { fixed, emitted } = queriesModel(CAPTURES.invalidRedundancy())
    expect(live(fixed[0]).redundancy).toEqual({
      tone: 'danger',
      text: 'Unexpected metric on User action · redundancy 0.5 · k 10',
    })
    expect(emitted.queries.map((query) => query.redundancy)).toEqual([
      { tone: 'danger', text: 'Out of range · redundancy 0.4 · k null (incomplete pair)' },
      {
        tone: 'danger',
        text: 'Out of range · redundancy 1.2 · k 11 (expected 0–1 over integer k in 1–10)',
      },
      { tone: 'danger', text: 'Out of range · redundancy 1.2 · k 10 (expected ratio in 0–1)' },
    ])
  })

  it('prints a bad count the same way, and a small corpus as no fault', () => {
    const { queries } = queriesModel(CAPTURES.invalidCounts()).emitted
    expect(queries.map((query) => query.redundancy)).toEqual([
      { tone: 'danger', text: 'Out of range · redundancy 0.5 · k 11 (expected integer k in 1–10)' },
      {
        tone: 'danger',
        text: 'Out of range · redundancy 0.5 · k 3 (ratio does not match integer count for k)',
      },
      {
        tone: 'muted',
        text: 'redundancy 0.75 · 3 of 4 top-K already seated · small corpus (k < 5)',
      },
    ])
  })

  // Half a pair, a negative ratio, a fractional k and a ratio of four digits: no fixture has them.
  it.each<[Pair, string]>([
    [[null, 10], 'Out of range · redundancy null · k 10 (incomplete pair)'],
    [[-0.1, 10], 'Out of range · redundancy -0.1 · k 10 (expected ratio in 0–1)'],
    [[0.5, 2.5], 'Out of range · redundancy 0.5 · k 2.5 (expected integer k in 1–10)'],
    [[1.0833, 10], 'Out of range · redundancy 1.0833 · k 10 (expected ratio in 0–1)'],
  ])('neither rounds nor clamps %j', (pair, text) => {
    expect(lineOfQ4(pair)).toEqual({ tone: 'danger', text })
  })

  it('names the slot that holds half a metric it should have none of', () => {
    const [, , summary] = queriesModel(withPair(2, [null, 4])).fixed
    expect(live(summary).redundancy).toEqual({
      tone: 'danger',
      text: 'Unexpected metric on Last summary · redundancy null · k 4',
    })
  })

  const withStray = (payload: ProbeCapturePayload, [redundancy, k]: Pair) => ({
    ...payload,
    queries: payload.queries.map((query, at) =>
      at === 1 ? { ...query, redundancy, redundancy_k: k } : query,
    ),
  })

  it.each<[Pair, string]>([
    [[0.5, 10], 'Unexpected metric on Scene digest · redundancy 0.5 · k 10'],
    [[null, 4], 'Unexpected metric on Scene digest · redundancy null · k 4'],
    [[0.5, null], 'Unexpected metric on Scene digest · redundancy 0.5 · k null'],
  ])('names a slot with no text that holds %j', (pair, text) => {
    const [, digest] = queriesModel(withStray(asked(), pair)).fixed
    expect(digest).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state: 'absent',
      redundancy: { tone: 'danger', text },
    })
  })

  it('names a slot that was never built and holds a metric', () => {
    const payload = withStray(CAPTURES.failedAt('floor_queries'), [0.5, 10])
    expect(queriesModel(payload).fixed[1]).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state: 'notBuilt',
      redundancy: {
        tone: 'danger',
        text: 'Unexpected metric on Scene digest · redundancy 0.5 · k 10',
      },
    })
  })

  it('has no line for a slot the capture does not hold at all', () => {
    const payload = asked()
    const queries = payload.queries.filter((query) => query.source !== 'structural_digest')
    expect(queriesModel({ ...payload, queries }).fixed[1]).toEqual({
      slot: 'digest',
      heading: 'Scene digest',
      state: 'absent',
      redundancy: null,
    })
  })

  it('says an unmeasured query of a good capture had nothing to be measured over', () => {
    const { queries } = queriesModel(CAPTURES.zeroBudget()).emitted
    expect(queries.map((query) => query.redundancy)).toEqual([{ tone: 'muted', text: NO_HITS }])
  })

  it('words the two Q4s of the scored capture', () => {
    const { queries } = queriesModel(CAPTURES.scored()).emitted
    expect(queries.map((query) => query.redundancy)).toEqual([
      { tone: 'muted', text: 'redundancy 0.10 · 1 of 10 top-K already seated' },
      {
        tone: 'warning',
        text: 'redundancy 0.80 · 8 of 10 top-K already seated — spent weight on rows the turn already had',
      },
    ])
  })
})

/** What an empty scan text is, by the stage that failed: read in the pre-read, so two are early. */
const EMPTY_SCAN_AT: readonly (readonly [CaptureFailureStage, 'notBuilt' | 'absent'])[] = [
  ['resolve', 'notBuilt'],
  ['pre_read', 'notBuilt'],
  ['sync', 'absent'],
  ['source_load', 'absent'],
  ['floor_queries', 'absent'],
  ['query_embed', 'absent'],
  ['knn', 'absent'],
  ['rank_chapters', 'absent'],
  ['happenings_pool', 'absent'],
  ['rank_all', 'absent'],
]

describe('the scan text', () => {
  const scanOf = (payload: ProbeCapturePayload) => queriesModel(payload).scan

  it('is handed over whole', () => {
    const text = 'The lamps are lit.\nKael waits.'
    expect(scanOf(asked({ scanText: text }))).toEqual({ state: 'present', text })
  })

  it('is absent from a good capture whose turn had none', () => {
    expect(scanOf(asked({ scanText: '' }))).toEqual({ state: 'absent' })
  })

  it('was never read at resolve', () => {
    expect(scanOf(CAPTURES.failedAt('resolve'))).toEqual({ state: 'notBuilt' })
  })

  it('has every stage written out here', () => {
    expect(EMPTY_SCAN_AT.map(([stage]) => stage)).toEqual([...CAPTURE_FAILURE_STAGES])
  })

  it.each(EMPTY_SCAN_AT)('at %s is %s when empty, and present when not', (stage, state) => {
    const patch = failedAs(stage)
    expect(scanOf(asked({ scanText: '', patch }))).toEqual({ state })
    expect(scanOf(asked({ scanText: 'Kael waits.', patch }))).toEqual({
      state: 'present',
      text: 'Kael waits.',
    })
  })
})
