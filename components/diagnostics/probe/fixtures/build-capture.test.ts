import { describe, expect, it } from 'vitest'

import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'
import { captureSummarySchema, decodeCapture } from '@/lib/probe'
import { RANKER_DEFAULTS, RETRIEVAL_TYPES } from '@/lib/retrieval'

import {
  buildFixtureCapture,
  captureRowOf,
  deepFreeze,
  storedCaptureOf,
  TIMING_MIX,
} from './build-capture'

// " stone" is one token, so a text of n of them costs n and its row a few more.
const stones = (count: number): string => Array.from({ length: count }, () => 'stone').join(' ')

describe('buildFixtureCapture', () => {
  it('gives back whole through the decoder', () => {
    const payload = buildFixtureCapture()
    expect(decodeCapture(captureRowOf(payload)).payload).toEqual(payload)
    expect(payload).toMatchObject({ capture_mode: 'light', failure_reason: null })
    expect(payload.queries.map((query) => query.source)).toEqual([
      'user_action',
      'structural_digest',
      'piggyback_summary',
    ])
    for (const query of payload.queries) expect(query.token_count).toBeGreaterThan(0)
  })

  it('builds the same payload for the same options, and another for another seed', () => {
    const options = { pools: { happenings: 12, entities: 6 }, mode: 'deep' as const }
    expect(buildFixtureCapture(options)).toEqual(buildFixtureCapture(options))
    expect(buildFixtureCapture({ ...options, seed: 2 }).pools).not.toEqual(
      buildFixtureCapture(options).pools,
    )
  })

  it('keeps 200 of a pool of 230 and cuts the rest', () => {
    const payload = buildFixtureCapture({ pools: { happenings: 230 } })
    expect(payload.funnels.happenings).toMatchObject({ pool_size: 230, pre_filtered_size: 200 })
    const drops = payload.pools.happenings.map((row) => row.drop_reason)
    expect(drops.filter((reason) => reason === 'pre_filtered')).toHaveLength(30)
    // Unrelated vectors alone score under the minimum and seat nothing.
    expect(drops).toContain('not_dropped')
    expect(drops).toContain('below_threshold')
  })

  it('scores an explicit row with the ranker, pin and keyword included', () => {
    const payload = buildFixtureCapture({
      rows: {
        lore: [
          { id: 'lo_1', name: 'Tides', sims: [0.6, 0.5, 0.4], pinSignal: 0.4, keywordHit: true },
        ],
      },
    })
    const [row] = payload.pools.lore
    expect(row.sim_blend).toBeCloseTo(0.51333, 5)
    expect(row.final_score).toBeCloseTo(0.66467, 5)
    expect(row.final_score).toBe(
      row.sim_blend * row.recency_factor * (1 + 0.25 * row.pin_signal) + row.kw_boost_value,
    )
    // Alone, so diversity takes nothing off but the scaling.
    expect(row.mmr_score).toBeCloseTo(0.4985, 5)
    expect(row).toMatchObject({ mmr_rank: 0, drop_reason: 'not_dropped', kw_boost_value: 0.1 })
  })

  it('ages a happening, its pin slowing the decay', () => {
    const payload = buildFixtureCapture({
      rows: {
        happenings: [
          { id: 'hp_1', name: 'Flood', sims: [0.6, 0.5, 0.4], chaptersOld: 10, pinSignal: 0.5 },
        ],
      },
    })
    const [row] = payload.pools.happenings
    expect(row.recency_factor).toBeCloseTo(0.70469, 5)
    expect(row.final_score).toBeCloseTo(0.36174, 5)
  })

  it('takes no diversity penalty between explicit rows without a vector', () => {
    const payload = buildFixtureCapture({
      rows: {
        threads: [
          { id: 'th_1', name: 'One', sims: [0.6, 0.6, 0.6] },
          { id: 'th_2', name: 'Two', sims: [0.5, 0.5, 0.5] },
        ],
      },
    })
    expect(payload.pools.threads).toHaveLength(2)
    for (const row of payload.pools.threads) expect(row.mmr_score).toBe(0.75 * row.final_score)
  })

  it('writes what each kind of row was', () => {
    const sims = [0.6, 0.5, 0.4]
    const { pools } = buildFixtureCapture({
      rows: {
        entities: [{ id: 'en_1', name: 'Docks', sims, entityKind: 'location', status: 'staged' }],
        happenings: [
          { id: 'hp_1', name: 'Fall', sims, commonKnowledge: true, chaptersOld: 9, pinSignal: 0.9 },
        ],
        threads: [{ id: 'th_1', name: 'Debt', sims, status: 'failed' }],
        chapters: [{ id: 'ch_1', name: 'Low water', sims, chapterNumber: 5 }],
      },
    })
    expect(pools.entities[0]).toMatchObject({ entity_kind: 'location', status: 'staged' })
    expect(pools.happenings[0]).toMatchObject({
      common_knowledge: true,
      chapters_old: 0,
      pin_signal: 0,
      recency_factor: 1,
    })
    expect(pools.threads[0]).toMatchObject({ status: 'failed' })
    expect(pools.chapters[0]).toMatchObject({ chapter_number: 5 })
  })

  it('gives a generated thread an age only once it has ended', () => {
    const { threads } = buildFixtureCapture({ pools: { threads: 30 } }).pools
    const aged = threads.filter((row) => row.chapters_old > 0)
    const statuses = aged.map((row) => row.target_kind === 'thread' && row.status)
    expect([...new Set(statuses)].sort()).toEqual(['failed', 'resolved'])
  })

  it('boosts a happening inside a seated chapter and no other', () => {
    const { pools } = buildFixtureCapture({
      rows: {
        chapters: [
          { id: 'ch_in', name: 'Seated', sims: [0.8, 0.8, 0.8] },
          { id: 'ch_out', name: 'Dropped', sims: [0.05, 0.05, 0.05] },
        ],
        happenings: [
          { id: 'hp_in', name: 'In', sims: [0.5, 0.5, 0.5], occurredInChapter: 'ch_in' },
          { id: 'hp_out', name: 'Out', sims: [0.4, 0.4, 0.4], occurredInChapter: 'ch_out' },
        ],
      },
    })
    expect(pools.happenings.map((row) => [row.target_id, row.chapter_boost_applied])).toEqual([
      ['hp_in', true],
      ['hp_out', false],
    ])
    expect(pools.happenings[0].final_score).toBeCloseTo(0.65, 5)
  })

  it('leaves an absent slot without text and every row without a similarity to it', () => {
    const payload = buildFixtureCapture({ queries: { digest: false }, pools: { entities: 5 } })
    expect(payload.queries.map((query) => query.text === '')).toEqual([false, true, false])
    for (const row of payload.pools.entities)
      expect(row.sims.map((sim) => sim === null)).toEqual([false, true, false])
  })

  it('gives each emitted query the redundancy pair it was handed', () => {
    const payload = buildFixtureCapture({
      queries: { emitted: [{ redundancy: 0.8 }, { redundancy: 0.5, redundancyK: 4 }, {}] },
    })
    expect(payload.queries.slice(3).map((q) => [q.source, q.redundancy, q.redundancy_k])).toEqual([
      ['classifier_emitted', 0.8, 10],
      ['classifier_emitted', 0.5, 4],
      ['classifier_emitted', null, null],
    ])
  })

  it('lets the real keyword budget seat and cut the matches', () => {
    const payload = buildFixtureCapture({
      // The default share of 0.5 would seat both.
      budgets: { lore: 300 },
      keyword: {
        mode: 'inject',
        budgetShare: 0.4,
        matches: [
          {
            type: 'lore',
            id: 'lo_a',
            name: 'Ledgers',
            terms: ['tide'],
            priority: 10,
            text: stones(60),
            alsoInPool: true,
          },
          {
            type: 'lore',
            id: 'lo_b',
            name: 'Bells',
            terms: ['bell'],
            priority: 50,
            text: stones(60),
          },
        ],
      },
    })
    expect(
      payload.keyword_injections.map((i) => [i.target_id, i.seated, i.priority, i.terms]),
    ).toEqual([
      ['lo_b', true, 50, ['bell']],
      ['lo_a', false, 10, ['tide']],
    ])
    expect(payload.pools.lore.map((row) => [row.target_id, row.kw_boost_value])).toEqual([
      ['lo_a', 0.1],
    ])
    expect(payload.params.keywordRetrieval).toMatchObject({ mode: 'inject', budgetShare: 0.4 })
  })

  it('boosts the pool row of a match only when the scan text names it', () => {
    const payload = buildFixtureCapture({
      budgets: { entities: 75, lore: 75 },
      // A lore title is no term, so naming Harbour dues boosts nothing.
      scanText: 'Ask the ferrywoman about Tobb and the Harbour dues.',
      keyword: {
        mode: 'inject',
        budgetShare: 0.4,
        cascade: true,
        matches: [
          {
            type: 'lore',
            id: 'lo_seated',
            name: 'Crossings',
            terms: ['ferrywoman'],
            priority: 1,
            text: 'She keeps the lighthouse and the beacon.',
          },
          {
            type: 'lore',
            id: 'lo_cascade',
            name: 'Harbour dues',
            terms: ['lighthouse'],
            priority: 1,
            text: stones(60),
            alsoInPool: true,
          },
          {
            type: 'lore',
            id: 'lo_told',
            name: 'Harbour lights',
            terms: ['beacon'],
            priority: 1,
            text: stones(60),
          },
          {
            type: 'entities',
            id: 'en_named',
            name: 'Tobb',
            terms: ['smuggler'],
            priority: 1,
            text: stones(60),
            alsoInPool: true,
          },
        ],
      },
      rows: {
        lore: [{ id: 'lo_told', name: 'Harbour lights', sims: [0.5, 0.5, 0.5], keywordHit: true }],
      },
    })
    expect(payload.keyword_injections.map((i) => [i.target_id, i.seated])).toEqual([
      ['en_named', false],
      ['lo_seated', true],
      ['lo_cascade', false],
      ['lo_told', false],
    ])
    const boosts = [...payload.pools.entities, ...payload.pools.lore]
    expect(boosts.map((row) => [row.target_id, row.kw_boost_value])).toEqual([
      ['en_named', 0.1],
      ['lo_told', 0.1],
      ['lo_cascade', 0],
    ])
  })

  it('seats a floor row for every source, an always row of each kind included', () => {
    const { structural_floor } = buildFixtureCapture({
      floor: [
        { source: 'scene_entity', name: 'Aria' },
        { source: 'current_location', name: 'The study' },
        { source: 'scene_faction', name: 'House Eldrin' },
        { source: 'held_item', name: 'Brass key', text: 'It opens one drawer.' },
        { source: 'loose_item', name: 'Oil lamp' },
        { source: 'active_thread', name: 'The locked letter' },
        { source: 'always', kind: 'entity', name: 'The archivist' },
        { source: 'always', kind: 'lore', name: 'The flood accord' },
        { source: 'always', kind: 'thread', name: 'The long debt' },
      ],
    })
    expect(structural_floor.map((row) => [row.source, row.target_kind, row.display_name])).toEqual([
      ['scene_entity', 'entity', 'Aria'],
      ['current_location', 'entity', 'The study'],
      ['scene_faction', 'entity', 'House Eldrin'],
      ['held_item', 'entity', 'Brass key'],
      ['loose_item', 'entity', 'Oil lamp'],
      ['active_thread', 'thread', 'The locked letter'],
      ['always', 'entity', 'The archivist'],
      ['always', 'lore', 'The flood accord'],
      ['always', 'thread', 'The long debt'],
    ])
    for (const row of structural_floor) expect(row.tokens).toBeGreaterThan(0)
  })

  it('takes budgets, ranker values and buffer settings over the defaults', () => {
    const { params, funnels } = buildFixtureCapture({
      budgets: { threads: 0 },
      ranker: { minScoreThreshold: 0.3 },
      buffer: { protectedBuffer: 4 },
    })
    expect(funnels.threads.type_budget).toBe(0)
    expect(params.retrievalBudgets).toEqual({
      ...STORY_SETTINGS_DEFAULTS.retrievalBudgets,
      threads: 0,
    })
    expect(params.ranker).toEqual({ ...RANKER_DEFAULTS, minScoreThreshold: 0.3 })
    expect(params).toMatchObject({
      protectedBuffer: 4,
      partialChapterBuffer: STORY_SETTINGS_DEFAULTS.partialChapterBuffer,
    })
  })

  it.each([
    ['a story with nothing older', {}, 4],
    ['the timing mix, its chapters running to 60', { pools: TIMING_MIX }, 61],
    [
      'an explicit row older than any chapter',
      {
        rows: {
          happenings: [{ id: 'hp_1', name: 'Flood', sims: [0.6, 0.5, 0.4], chaptersOld: 10 }],
          chapters: [{ id: 'ch_1', name: 'Low water', sims: [0.6, 0.5, 0.4], chapterNumber: 5 }],
        },
      },
      11,
    ],
  ])('opens a chapter past every row of %s', (_, options, chapter) => {
    expect(buildFixtureCapture(options).chapter_number).toBe(chapter)
  })

  it('is frozen at every depth, and freezes no default of the app', () => {
    const payload = buildFixtureCapture({
      pools: { lore: 2 },
      patch: (built) => ({ ...built, entry_number: 9 }),
    })
    expect(payload.entry_number).toBe(9)
    expect(() => {
      payload.queries[0].text = 'written'
    }).toThrow(TypeError)
    expect(() => {
      payload.pools.lore[0].sims[0] = 1
    }).toThrow(TypeError)
    expect(Object.isFrozen(payload.params.ranker.weights)).toBe(true)
    expect(Object.isFrozen(RANKER_DEFAULTS)).toBe(false)
    const frozen = Object.entries(RANKER_DEFAULTS).filter(
      ([, value]) => typeof value === 'object' && Object.isFrozen(value),
    )
    expect(frozen).toEqual([])
    expect(Object.isFrozen(STORY_SETTINGS_DEFAULTS.retrievalBudgets)).toBe(false)
  })

  it('keeps 200, 200, 200, 120 and 60 rows of the timing mix, a vector on each', () => {
    const payload = buildFixtureCapture({ pools: TIMING_MIX, mode: 'deep' })
    expect(
      RETRIEVAL_TYPES.map((type) => [
        type,
        payload.funnels[type].pool_size,
        payload.funnels[type].pre_filtered_size,
      ]),
    ).toEqual([
      ['entities', 297, 200],
      ['lore', 297, 200],
      ['happenings', 296, 200],
      ['threads', 120, 120],
      ['chapters', 60, 60],
    ])
    for (const type of RETRIEVAL_TYPES) {
      const pool = payload.pools[type]
      expect(pool.every((row) => row.vector !== undefined)).toBe(true)
      expect(pool.some((row) => row.selected)).toBe(true)
      expect(pool.some((row) => !row.selected)).toBe(true)
    }
  })

  it.each([
    ['resolve', 'init'],
    ['knn', 'call'],
    ['rank_all', 'unexpected'],
  ] as const)('builds a pass that failed at %s', (stage, reason) => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      pools: { entities: 3, chapters: 3 },
      failure: { stage, reason, detail: 'It broke.' },
    })
    const stored = decodeCapture(captureRowOf(payload))
    expect(stored.failureReason).toBe(reason)
    expect(stored.payload).toEqual(payload)
    expect(payload).toMatchObject({
      failure_reason: reason,
      failure_stage: stage,
      failure_detail: 'It broke.',
      capture_mode: 'light',
    })
    expect(payload.pools.chapters).toHaveLength(stage === 'rank_all' ? 3 : 0)
    expect(payload.pools.entities).toHaveLength(0)
  })

  it('holds all five types when ranking had finished before the fault', () => {
    const payload = buildFixtureCapture({
      pools: { entities: 3, chapters: 3 },
      failure: { stage: 'rank_all', reason: 'unexpected', detail: 'It broke.', afterRanking: true },
    })
    expect(payload.pools.entities).toHaveLength(3)
    expect(payload.funnels.happenings.type_budget).toBe(1500)
  })

  it.each([
    [
      'a similarity to a query with no text',
      () =>
        buildFixtureCapture({
          queries: { digest: false },
          rows: { lore: [{ id: 'lo_1', name: 'Tides', sims: [0.5, 0.5, 0.5] }] },
        }),
      'fixture row lo_1 scores query 1, which has no text',
    ],
    [
      'more explicit rows than the dimension has directions',
      () =>
        buildFixtureCapture({
          dimension: 1,
          rows: {
            lore: [
              { id: 'lo_1', name: 'One', sims: [0.5, 0.5, 0.5] },
              { id: 'lo_2', name: 'Two', sims: [0.4, 0.4, 0.4] },
            ],
          },
        }),
      'fixture row lo_2: no one-hot vector is left at dimension 1',
    ],
    [
      'a floor row nothing would seat',
      () => buildFixtureCapture({ floor: [{ source: 'loose_item', name: 'Oil lamp' }] }),
      'fixture floor: an item or a faction has no scene entity or location to hang on',
    ],
    [
      'a keyword match the scan text never names',
      () =>
        buildFixtureCapture({
          scanText: 'Nothing of note.',
          keyword: {
            mode: 'inject',
            matches: [{ type: 'lore', id: 'lo_1', name: 'Tides', terms: ['tide'], priority: 1 }],
          },
        }),
      'fixture keyword match lo_1 was never matched',
    ],
    [
      'a boost the scan text never names',
      () =>
        buildFixtureCapture({
          scanText: 'Nothing of note.',
          keyword: {
            mode: 'boost',
            matches: [
              {
                type: 'lore',
                id: 'lo_1',
                name: 'Tides',
                terms: ['tide'],
                priority: 1,
                alsoInPool: true,
              },
            ],
          },
        }),
      'fixture keyword match lo_1 was never matched',
    ],
    [
      'a boost for a row in no pool',
      () =>
        buildFixtureCapture({
          keyword: {
            mode: 'boost',
            matches: [{ type: 'lore', id: 'lo_1', name: 'Tides', terms: ['tide'], priority: 1 }],
          },
        }),
      'fixture keyword match lo_1 is in no pool to be boosted',
    ],
  ])('refuses %s', (_, build, message) => {
    expect(build).toThrow(message)
  })
})

describe('deepFreeze', () => {
  it('passes over a typed array, which cannot be frozen', () => {
    const held = deepFreeze({ vector: Float32Array.of(1, 0), nested: { list: [1] } })
    expect(Object.isFrozen(held.nested.list)).toBe(true)
    expect(Object.isFrozen(held.vector)).toBe(false)
  })
})

describe('captureRowOf', () => {
  it('gives the ten columns in order, an override in the payload as well', () => {
    const payload = buildFixtureCapture()
    const row = captureRowOf(payload, {
      id: 'pc_9',
      branchId: 'br_fork',
      capturedAt: 4242,
      actionId: 'act_9',
      targetEntryId: 'entry_9',
    })
    expect(row).toHaveLength(10)
    const [id, branchId, capturedAt, mode, reason, size, bytes, summary, actionId, entryId] = row
    expect([id, branchId, capturedAt, mode, reason, actionId, entryId]).toEqual([
      'pc_9',
      'br_fork',
      4242,
      'light',
      null,
      'act_9',
      'entry_9',
    ])
    expect(size).toBe((bytes as Uint8Array).byteLength)
    expect(captureSummarySchema.parse(JSON.parse(summary as string))).toMatchObject({
      entry_number: payload.entry_number,
    })
    expect(decodeCapture(row).payload).toMatchObject({
      branch_id: 'br_fork',
      captured_at: 4242,
      action_id: 'act_9',
      target_entry_id: 'entry_9',
    })
  })

  it('takes a lost payload and a damaged summary as they are', () => {
    const row = captureRowOf(buildFixtureCapture(), { payload: null, summary: 'x' })
    expect(row.slice(5, 8)).toEqual([null, null, 'x'])
  })
})

describe('storedCaptureOf', () => {
  it('is the decoded row, its payload frozen again', () => {
    const payload = buildFixtureCapture({ pools: { chapters: 2 } })
    const stored = storedCaptureOf(payload, { id: 'pc_open' })
    expect(stored).toMatchObject({ id: 'pc_open', captureMode: 'light', failureReason: null })
    expect(stored.payload).toEqual(payload)
    expect(() => {
      stored.payload.pools.chapters[0].selected = false
    }).toThrow(TypeError)
  })
})
