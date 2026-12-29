import { describe, expect, it } from 'vitest'

import {
  CAPTURE_FAILURE_STAGES,
  type DropReason,
  type ProbeCapturePayload,
  type StructuralFloorRow,
  type StructuralFloorSeat,
} from '@/lib/db'
import { simulateCapture, type SimulatedRow } from '@/lib/probe'

import { capturedSeats, selectedModel, type FloorGroup, type SelectedModel } from './selected-model'
import {
  buildFixtureCapture,
  storedCaptureOf,
  type CaptureBuildOptions,
} from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const NO_POOLS = { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 } as const
/** One live query, so a row has one similarity that counts. */
const Q1_ALONE = { digest: false, summary: false, emitted: [] } as const
const near = (similarity: number) => [similarity, null, null]

const floorRow = (seat: StructuralFloorSeat, name: string, tokens: number): StructuralFloorRow => ({
  ...seat,
  target_id: `fl_${name}`,
  display_name: name,
  tokens,
})

const STORED_FLOOR: readonly StructuralFloorRow[] = [
  floorRow({ target_kind: 'entity', source: 'scene_entity' }, 'Aria', 200),
  floorRow({ target_kind: 'entity', source: 'loose_item' }, 'Torn page', 15),
  floorRow({ target_kind: 'entity', source: 'held_item' }, 'Lantern', 25),
  floorRow({ target_kind: 'entity', source: 'scene_entity' }, 'Kael', 120),
  floorRow({ target_kind: 'entity', source: 'current_location' }, 'The study', 110),
  floorRow({ target_kind: 'entity', source: 'scene_faction' }, 'The river guild', 90),
  floorRow({ target_kind: 'entity', source: 'held_item' }, 'Brass key', 20),
  floorRow({ target_kind: 'thread', source: 'active_thread' }, 'The locked letter', 100),
  floorRow({ target_kind: 'thread', source: 'active_thread' }, 'The drowned bell', 50),
  floorRow({ target_kind: 'entity', source: 'always' }, 'Maelis', 60),
  floorRow({ target_kind: 'lore', source: 'always' }, 'The old tongue', 50),
  floorRow({ target_kind: 'thread', source: 'always' }, 'The long siege', 30),
]

/** One row of each kind that seats, a second entity, and one entity under the minimum. */
const ROWS: CaptureBuildOptions['rows'] = {
  entities: [
    { id: 'en_hael', name: 'Old Hael', sims: near(0.05) },
    {
      id: 'en_eldrin',
      name: 'House Eldrin',
      sims: near(0.8),
      entityKind: 'faction',
      status: 'active',
    },
    { id: 'en_vael', name: 'Vael', sims: near(0.9), entityKind: 'character', status: 'staged' },
  ],
  lore: [{ id: 'lo_custom', name: 'The locked-letter custom', sims: near(0.7), pinSignal: 0.29 }],
  happenings: [{ id: 'hp_vow', name: "Linde's vow", sims: near(0.7) }],
  threads: [{ id: 'th_sender', name: 'Who sent the letter', sims: near(0.7), status: 'pending' }],
  chapters: [{ id: 'ch_road', name: 'The long road', sims: near(0.7), chapterNumber: 3 }],
}

const built = (over: CaptureBuildOptions = {}): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: Q1_ALONE,
    rows: ROWS,
    keyword: { mode: 'boost' },
    ...over,
  })

/** Over a chosen floor and buffer, the rest as the ranker left it. */
const withFloor = (floor: readonly StructuralFloorRow[], buffer: number): ProbeCapturePayload =>
  built({
    patch: (payload) => ({
      ...payload,
      prompt_buffer_tokens: buffer,
      structural_floor: [...floor],
    }),
  })

/** Figures no other part of the capture adds up to, so each total shows what it was read from. */
const withFigures = (): ProbeCapturePayload =>
  built({
    patch: (captured) => ({
      ...captured,
      prompt_buffer_tokens: 1820,
      structural_floor: [...STORED_FLOOR],
      funnels: {
        entities: { ...captured.funnels.entities, tokens_used: 990 },
        lore: { ...captured.funnels.lore, tokens_used: 1610 },
        happenings: { ...captured.funnels.happenings, tokens_used: 705 },
        threads: { ...captured.funnels.threads, tokens_used: 300 },
        chapters: { ...captured.funnels.chapters, tokens_used: 360 },
      },
    }),
  })

const idsOf = (model: SelectedModel) => model.floor.map((group) => group.id)

function openGroup(model: SelectedModel, id: FloorGroup['id']) {
  const group = model.floor.find((at) => at.id === id)
  if (group === undefined || !('rows' in group)) throw new Error(`No open group ${id}`)
  return group
}

function typeOf(model: SelectedModel, type: SelectedModel['types'][number]['type']) {
  const found = model.types.find((at) => at.type === type)
  if (found === undefined) throw new Error(`No retrieved type ${type}`)
  return found
}

function matchOf(payload: ProbeCapturePayload, id: string) {
  const match = payload.keyword_injections.find((at) => at.target_id === id)
  if (match === undefined) throw new Error(`No keyword match ${id}`)
  return match
}

function entityOf(payload: ProbeCapturePayload, id: string) {
  const row = payload.pools.entities.find((at) => at.target_id === id)
  if (row === undefined) throw new Error(`No entity row ${id}`)
  return row
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)
const usedOf = (payload: ProbeCapturePayload) =>
  sum(Object.values(payload.funnels).map((funnel) => funnel.tokens_used ?? Number.NaN))

describe('what is always sent', () => {
  it("groups the floor by source in canon's order, not the payload's", () => {
    const { floor } = selectedModel(withFloor(STORED_FLOOR, 1820))
    const key = expect.any(String)
    expect(floor).toEqual([
      { id: 'buffer', tokens: 1820 },
      {
        id: 'scene_entity',
        key: 'floor:scene_entity',
        tokens: 320,
        count: 2,
        rows: [
          { key, name: 'Aria', tokens: 200, tag: null },
          { key, name: 'Kael', tokens: 120, tag: null },
        ],
      },
      {
        id: 'scene_faction',
        key: 'floor:scene_faction',
        tokens: 90,
        count: 1,
        rows: [{ key, name: 'The river guild', tokens: 90, tag: null }],
      },
      { id: 'current_location', name: 'The study', tokens: 110 },
      {
        id: 'items',
        key: 'floor:items',
        tokens: 60,
        count: 3,
        held: 2,
        loose: 1,
        rows: [
          { key, name: 'Lantern', tokens: 25, tag: 'held' },
          { key, name: 'Brass key', tokens: 20, tag: 'held' },
          { key, name: 'Torn page', tokens: 15, tag: 'loose' },
        ],
      },
      {
        id: 'active_thread',
        key: 'floor:active_thread',
        tokens: 150,
        count: 2,
        rows: [
          { key, name: 'The locked letter', tokens: 100, tag: null },
          { key, name: 'The drowned bell', tokens: 50, tag: null },
        ],
      },
      {
        id: 'always',
        key: 'floor:always',
        tokens: 140,
        count: 3,
        rows: [
          { key, name: 'Maelis', tokens: 60, tag: 'entity' },
          { key, name: 'The old tongue', tokens: 50, tag: 'lore' },
          { key, name: 'The long siege', tokens: 30, tag: 'thread' },
        ],
      },
    ])
  })

  it('puts factions before the location over a floor the writer built the other way', () => {
    const payload = CAPTURES.light()
    const stored = payload.structural_floor.map((row) => row.source)
    expect(stored.indexOf('current_location')).toBeLessThan(stored.indexOf('scene_faction'))
    expect(idsOf(selectedModel(payload))).toEqual([
      'buffer',
      'scene_entity',
      'scene_faction',
      'current_location',
      'items',
      'active_thread',
      'always',
    ])
  })

  it('leaves out a group with no row, and keeps the buffer of a good capture at 0', () => {
    const loose = STORED_FLOOR.filter((row) => row.source === 'loose_item')
    const model = selectedModel(withFloor(loose, 0))
    expect(idsOf(model)).toEqual(['buffer', 'items'])
    expect(openGroup(model, 'items')).toMatchObject({ count: 1, held: 0, loose: 1 })
    expect(idsOf(selectedModel(withFloor([], 0)))).toEqual(['buffer'])
  })

  it('gives two rows of one id a key each', () => {
    const twice = STORED_FLOOR.slice(0, 1)
    const model = selectedModel(withFloor([...twice, ...twice], 0))
    const keys = openGroup(model, 'scene_entity').rows.map((row) => row.key)
    expect(new Set(keys).size).toBe(2)
  })
})

describe('the totals', () => {
  it('adds the buffer to the floor, and the five types to each other', () => {
    expect(selectedModel(withFigures())).toMatchObject({
      total: 6655,
      alwaysSent: 2690,
      retrieved: 3965,
      failed: false,
      anyRanked: true,
    })
  })

  it("counts a keyword match once, inside its type's figure", () => {
    const payload = CAPTURES.keyword()
    const model = selectedModel(payload)
    const floor = sum(payload.structural_floor.map((row) => row.tokens))
    expect(model.total).toBe(payload.prompt_buffer_tokens + floor + usedOf(payload))
    expect(model.keyword).toHaveLength(2)
    expect(model.keyword.every((match) => match.tokens > 0)).toBe(true)
  })
})

describe('figures under a bad budget', () => {
  /** Lore's budget bad, the others' figures chosen, then packed and decoded as a reader gets it. */
  const underBudget = (lore: number, loreUsed?: number): ProbeCapturePayload =>
    storedCaptureOf(
      built({
        budgets: { lore },
        patch: (captured) => {
          const used = (type: keyof typeof captured.funnels, tokens_used: number | null) => ({
            ...captured.funnels[type],
            tokens_used,
          })
          return {
            ...captured,
            prompt_buffer_tokens: 1820,
            structural_floor: [],
            funnels: {
              entities: used('entities', 990),
              lore: used('lore', loreUsed ?? captured.funnels.lore.tokens_used),
              happenings: used('happenings', 705),
              threads: used('threads', 300),
              chapters: used('chapters', 360),
            },
          }
        },
      }),
    ).payload

  it('leaves both totals out where one type is missing its figure', () => {
    const model = selectedModel(underBudget(Number.NaN))
    expect(model).toMatchObject({ total: null, retrieved: null, alwaysSent: 1820 })
    expect(typeOf(model, 'lore')).toMatchObject({ tokensUsed: null, budget: null })
    expect(typeOf(model, 'entities')).toMatchObject({ tokensUsed: 990, budget: 1200 })
  })

  it('draws and sums a negative figure as it is', () => {
    const model = selectedModel(underBudget(-5, -7))
    expect(model).toMatchObject({ total: 4168, retrieved: 2348, alwaysSent: 1820 })
    expect(typeOf(model, 'lore')).toMatchObject({ tokensUsed: -7, budget: -5 })
  })
})

describe('keyword matches', () => {
  it('lists the seated ones alone, with their kind and terms', () => {
    const payload = CAPTURES.keyword()
    const [entity, lore] = [matchOf(payload, 'en_kw_seated'), matchOf(payload, 'lo_kw_seated')]
    const model = selectedModel(payload)
    expect(model.keyword).toEqual([
      {
        key: expect.any(String),
        name: entity.display_name,
        kind: 'entity',
        terms: entity.terms,
        tokens: entity.tokens_estimated,
      },
      {
        key: expect.any(String),
        name: lore.display_name,
        kind: 'lore',
        terms: lore.terms,
        tokens: lore.tokens_estimated,
      },
    ])
    expect(model.types.map(({ type, keywordTokens }) => [type, keywordTokens])).toEqual([
      ['entities', entity.tokens_estimated],
      ['lore', lore.tokens_estimated],
      ['happenings', 0],
      ['threads', 0],
      ['chapters', 0],
    ])
  })

  it('gives two matches of one id a key each', () => {
    const match = {
      target_kind: 'lore' as const,
      target_id: 'lo_twice',
      display_name: 'The flood accord',
      terms: ['accord'],
      tokens_estimated: 12,
      seated: true,
      priority: 1,
    }
    const payload = built({
      patch: (captured) => ({ ...captured, keyword_injections: [match, match] }),
    })
    const keys = selectedModel(payload).keyword.map((at) => at.key)
    expect(keys).toHaveLength(2)
    expect(new Set(keys).size).toBe(2)
  })

  it('has none for a capture without any', () => {
    expect(selectedModel(built()).keyword).toEqual([])
  })
})

describe('what was retrieved', () => {
  it('lists the seated rows of each type in prompt order, with what each was', () => {
    const { types } = selectedModel(built())
    expect(
      types.map(({ type, rows }) => [type, rows.map(({ name, what }) => [name, what])]),
    ).toEqual([
      [
        'entities',
        [
          ['Vael', { kind: 'entity', entityKind: 'character', status: 'staged' }],
          ['House Eldrin', { kind: 'entity', entityKind: 'faction', status: 'active' }],
        ],
      ],
      // The captured pin is 0.29, which times 100 is 28.999999999999996.
      ['lore', [['The locked-letter custom', { kind: 'lore', priority: 29 }]]],
      ['happenings', [["Linde's vow", { kind: 'happening' }]]],
      ['threads', [['Who sent the letter', { kind: 'thread', status: 'pending' }]]],
      ['chapters', [['The long road', { kind: 'chapter', number: 3 }]]],
    ])
  })

  it("reads a thread's captured status", () => {
    const payload = built({
      rows: {
        threads: [{ id: 'th_toll', name: 'The bridge toll', sims: near(0.7), status: 'resolved' }],
      },
    })
    expect(typeOf(selectedModel(payload), 'threads').rows.map((row) => row.what)).toEqual([
      { kind: 'thread', status: 'resolved' },
    ])
  })

  it('reads a lore priority of 29 off the scored capture', () => {
    const lore = typeOf(selectedModel(CAPTURES.scored()), 'lore')
    expect(lore.rows.find((row) => row.name === 'The river rights')?.what).toEqual({
      kind: 'lore',
      priority: 29,
    })
  })

  it('follows the rank and not the pool', () => {
    // A pool is stored as it was read, which here is the worst rank first.
    const payload = built()
    expect(payload.pools.entities.map((row) => row.target_id)).toEqual([
      'en_hael',
      'en_eldrin',
      'en_vael',
    ])
    const [entities] = selectedModel(payload).types
    expect(entities.rows.map((row) => row.name)).toEqual(['Vael', 'House Eldrin'])
  })

  it("keys a row by its place in the whole pool, so a dropped row's id stays taken", () => {
    const payload = built({
      patch: (captured) => {
        const [vael, eldrin, hael] = ['en_vael', 'en_eldrin', 'en_hael'].map((id) =>
          entityOf(captured, id),
        )
        return {
          ...captured,
          pools: {
            ...captured.pools,
            entities: [{ ...hael, target_id: 'en_eldrin' }, vael, eldrin],
          },
        }
      },
    })
    const entities = typeOf(selectedModel(payload), 'entities')
    expect(entities.rows.map((row) => [row.name, row.key])).toEqual([
      ['Vael', 'en_vael'],
      ['House Eldrin', 'en_eldrin#2'],
    ])
  })

  it('keeps a type nothing was seated in, with its budget and no rows', () => {
    const payload = CAPTURES.firstTurn()
    const { types } = selectedModel(payload)
    expect(types.map(({ type, tokensUsed, rows }) => [type, tokensUsed, rows])).toEqual([
      ['entities', 0, []],
      ['lore', 0, []],
      ['happenings', 0, []],
      ['threads', 0, []],
      ['chapters', 0, []],
    ])
    expect(types.map((type) => type.budget)).toEqual([
      payload.funnels.entities.type_budget,
      payload.funnels.lore.type_budget,
      payload.funnels.happenings.type_budget,
      payload.funnels.threads.type_budget,
      payload.funnels.chapters.type_budget,
    ])
  })
})

/** Each with the number of types its pass ranked, so an empty list can't pass unseen. */
const EVERY_CAPTURE: readonly (readonly [string, number, () => ProbeCapturePayload])[] = [
  ['light', 5, () => CAPTURES.light()],
  ['deep', 5, () => CAPTURES.deep()],
  ['scored', 5, () => CAPTURES.scored()],
  ['revived', 5, () => CAPTURES.revived()],
  ['revivedPair', 5, () => CAPTURES.revivedPair()],
  ['keyword', 5, () => CAPTURES.keyword()],
  ['firstTurn', 5, () => CAPTURES.firstTurn()],
  ['preFilterTail', 5, () => CAPTURES.preFilterTail()],
  ['fullScale', 5, () => CAPTURES.fullScale()],
  ['zeroBudget', 5, () => CAPTURES.zeroBudget()],
  ['failedAfterRanking', 5, () => CAPTURES.failedAfterRanking()],
  ['invalidRedundancy', 5, () => CAPTURES.invalidRedundancy()],
  ...CAPTURE_FAILURE_STAGES.map(
    (stage) =>
      [
        `failedAt ${stage}`,
        stage === 'happenings_pool' || stage === 'rank_all' ? 1 : 0,
        () => CAPTURES.failedAt(stage),
      ] as const,
  ),
]

describe('every ranked type', () => {
  it.each(EVERY_CAPTURE)('adds up to the tokens it used: %s', (_, ranked, capture) => {
    const { types } = selectedModel(capture())
    expect(types).toHaveLength(ranked)
    for (const { type, keywordTokens, rows, tokensUsed } of types) {
      expect([type, keywordTokens + sum(rows.map((row) => row.tokens))]).toEqual([type, tokensUsed])
    }
  })
})

describe('a failed capture', () => {
  it('has the buffer and nothing retrieved at sync', () => {
    const payload = CAPTURES.failedAt('sync')
    const model = selectedModel(payload)
    expect(model).toMatchObject({
      failed: true,
      anyRanked: false,
      total: payload.prompt_buffer_tokens,
      alwaysSent: payload.prompt_buffer_tokens,
      retrieved: 0,
      types: [],
      keyword: [],
    })
    expect(idsOf(model)).toEqual(['buffer'])
  })

  it.each(['pre_read', 'sync', 'source_load'] as const)(
    'keeps the buffer at %s, where there is no floor yet',
    (stage) => {
      const payload = CAPTURES.failedAt(stage)
      expect(payload.prompt_buffer_tokens).toBeGreaterThan(0)
      expect(selectedModel(payload).floor).toEqual([
        { id: 'buffer', tokens: payload.prompt_buffer_tokens },
      ])
    },
  )

  it('has no buffer row at resolve, where none was read', () => {
    const model = selectedModel(CAPTURES.failedAt('resolve'))
    expect(model.floor).toEqual([])
    expect(model.total).toBe(0)
  })

  it.each(['resolve', 'pre_read', 'sync', 'source_load'] as const)(
    'had no floor built at %s, so its sum is not all that is always sent',
    (stage) => {
      expect(selectedModel(CAPTURES.failedAt(stage)).floorBuilt).toBe(false)
    },
  )

  it('had its floor built at floor & queries only where a row of it was stored', () => {
    const payload = CAPTURES.failedAt('floor_queries')
    expect(selectedModel(payload).floorBuilt).toBe(true)
    expect(selectedModel({ ...payload, structural_floor: [] }).floorBuilt).toBe(false)
  })

  it('had its floor built at KNN, though a new story has no row in it', () => {
    const payload = { ...CAPTURES.failedAt('knn'), structural_floor: [] }
    expect(selectedModel(payload)).toMatchObject({
      floorBuilt: true,
      alwaysSent: payload.prompt_buffer_tokens,
    })
  })

  it('lists the seated keyword matches at the chapter rank, before any type was ranked', () => {
    const model = selectedModel(CAPTURES.failedAt('rank_chapters'))
    expect(model).toMatchObject({ failed: true, anyRanked: false, retrieved: 0, types: [] })
    expect(model.keyword.map((match) => [match.name, match.kind])).toEqual([['Maren', 'entity']])
  })

  it('lists chapters alone, and the keyword matches, at the happenings pool', () => {
    const model = selectedModel(CAPTURES.failedAt('happenings_pool'))
    expect(model).toMatchObject({ failed: true, anyRanked: true })
    expect(model.types.map((type) => type.type)).toEqual(['chapters'])
    expect(model.types[0].rows.length).toBeGreaterThan(0)
    expect(model.keyword.map((match) => match.kind)).toEqual(['entity'])
  })

  it('lists all five once they were ranked', () => {
    const model = selectedModel(CAPTURES.failedAfterRanking())
    expect(model.failed).toBe(true)
    expect(model.types).toHaveLength(5)
  })
})

describe('the seats it is handed', () => {
  it("shows a result's rows and figures for that type, and the capture's for the others", () => {
    const payload = built()
    const { happenings } = simulateCapture(payload, { budgets: { happenings: 1 } }).types
    if (happenings.status !== 'simulated') throw new Error('Happenings was refused')

    const captured = selectedModel(payload)
    const model = selectedModel(payload, { ...capturedSeats(payload), happenings })
    expect(model.types.find((type) => type.type === 'happenings')).toMatchObject({
      tokensUsed: 0,
      budget: 1,
      rows: [],
    })
    const others = (at: SelectedModel) => at.types.filter((type) => type.type !== 'happenings')
    expect(others(model)).toEqual(others(captured))
    expect(captured.retrieved! - model.retrieved!).toBe(payload.funnels.happenings.tokens_used)
    expect(payload.funnels.happenings.tokens_used).toBeGreaterThan(0)
    expect(model.alwaysSent).toBe(captured.alwaysSent)
  })

  it('orders, filters and totals by the seats where they differ from the capture', () => {
    const payload = withFigures()
    const seat = (id: string, mmr_rank: number, drop_reason: DropReason): SimulatedRow => {
      const captured = entityOf(payload, id)
      return {
        captured,
        simulated: {
          sim_blend: captured.sim_blend,
          recency_factor: captured.recency_factor,
          kw_boost_value: captured.kw_boost_value,
          bypass_triggered: captured.bypass_triggered,
          final_score: captured.final_score,
          mmr_score: captured.mmr_score,
          mmr_rank,
          selected: drop_reason === 'not_dropped',
          drop_reason,
        },
        selectionFlip: null,
        scoreMoved: false,
        dropReasonChanged: false,
        bypassChanged: false,
      }
    }
    // Captured: Vael then House Eldrin seated, Old Hael below the threshold.
    expect(
      payload.pools.entities.map((row) => [row.target_id, row.mmr_rank, row.drop_reason]),
    ).toEqual([
      ['en_hael', 2, 'below_threshold'],
      ['en_eldrin', 1, 'not_dropped'],
      ['en_vael', 0, 'not_dropped'],
    ])
    const rows = [
      seat('en_vael', 2, 'over_budget'),
      seat('en_eldrin', 1, 'not_dropped'),
      seat('en_hael', 0, 'not_dropped'),
    ]
    const funnel = { ...payload.funnels.entities, tokens_used: 4000, type_budget: 5000 }
    const model = selectedModel(payload, { ...capturedSeats(payload), entities: { rows, funnel } })

    expect(typeOf(model, 'entities')).toMatchObject({ tokensUsed: 4000, budget: 5000 })
    expect(typeOf(model, 'entities').rows).toEqual([
      {
        key: 'en_hael',
        name: 'Old Hael',
        what: { kind: 'entity', entityKind: 'character', status: 'active' },
        tokens: entityOf(payload, 'en_hael').tokens_estimated,
      },
      {
        key: 'en_eldrin',
        name: 'House Eldrin',
        what: { kind: 'entity', entityKind: 'faction', status: 'active' },
        tokens: entityOf(payload, 'en_eldrin').tokens_estimated,
      },
    ])
    expect(model).toMatchObject({ total: 9665, alwaysSent: 2690, retrieved: 6975 })
  })

  it("leaves the keyword matches and their share the capture's", () => {
    const payload = CAPTURES.keyword()
    const funnel = { ...payload.funnels.entities, tokens_used: 4000, type_budget: 5000 }
    const entities = { rows: [], funnel }
    const model = selectedModel(payload, { ...capturedSeats(payload), entities })
    expect(typeOf(model, 'entities')).toMatchObject({
      tokensUsed: 4000,
      keywordTokens: matchOf(payload, 'en_kw_seated').tokens_estimated,
      rows: [],
    })
    expect(model.keyword).toEqual(selectedModel(payload).keyword)
  })
})
