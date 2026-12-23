import { DrizzleQueryError } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import {
  CAPTURE_FAILURE_REASONS,
  CAPTURE_FAILURE_STAGES,
  STRUCTURAL_FLOOR_SOURCES,
  type Entity,
  type ProbeCapturePayload,
  type StructuralFloorRow,
  type StructuralFloorSource,
} from '@/lib/db'
import { __resetHttpCallKnownSecrets, registerProviderSecrets } from '@/lib/diagnostics'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import { bundledPack } from '@/lib/prompts/bundled'
import { PER_TURN_NARRATIVE } from '@/lib/prompts/bundled/per-turn'
import { createEngine, renderWith } from '@/lib/prompts/engine'
import { MACRO_IDS } from '@/lib/prompts/ids'
import type { Pack } from '@/lib/prompts/types'
import {
  buildStructuralFloor,
  countTokens,
  rankPerType,
  RANKER_DEFAULTS,
  TOKENIZER_IDENTITY,
  type Candidate,
  type EntityRow,
  type LoreRow,
  type RankerParams,
  type RetrievalType,
  type StructuralFloor,
  type ThreadRow,
} from '@/lib/retrieval'
import { retrievalPartial, retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import { buildEntityViews, listedAncestorNames } from '@/lib/world'

import {
  failureCapture,
  loreBundle,
  loreCandidate,
  queryStack,
  querySlots,
  settings,
  successCapture,
  successOutcome,
} from './__tests__/fixtures'
import { buildCapturePayload, captureFailureDetail } from './payload'

const identity = {
  branchId: 'br_1',
  targetEntryId: 'ent_1',
  actionId: 'act_1',
  entryNumber: 1,
  userAction: null,
  chapterNumber: 1,
  capturedAt: 1_700_000_000_000,
  promptBuffer: '',
  scanText: '',
}

const zeroFunnel = {
  pool_size: 0,
  pre_filtered_size: 0,
  selected_count: 0,
  tokens_used: 0,
  type_budget: 0,
}

const ALL_TYPES: readonly RetrievalType[] = [
  'entities',
  'lore',
  'happenings',
  'threads',
  'chapters',
]

// TOTAL over RetrievalType: an unreached type is an empty pool and a zeroed
// funnel, never an absent key. `except` lists types the caller asserts itself.
const expectEmptyPools = (payload: ProbeCapturePayload, except: readonly RetrievalType[] = []) => {
  for (const type of ALL_TYPES) {
    if (except.includes(type)) continue
    expect(payload.pools[type]).toEqual([])
    expect(payload.funnels[type]).toEqual(zeroFunnel)
  }
}

const chapterCandidate = {
  kind: 'chapter' as const,
  id: 'ch_1',
  displayName: 'Chapter One: The Flood',
  renderedText: 'The city drowned before dawn.',
  sims: [0.9, 0.8, 0.7] as const,
  vector: Float32Array.from([0, 1]),
  chaptersOld: 0,
  pinSignal: 0,
  keywordHits: [],
  embeddingStale: false,
  chapterNumber: 1,
}

const chapterBundle = () =>
  rankPerType([chapterCandidate], 'chapters', 10_000, {
    params: RANKER_DEFAULTS,
    querySlots,
    chapterRanges: new Map(),
    countTokens,
  })

// A query-embed failure reaches the query stack but no pool (probe.md ->
// Failed captures): the sync-stage failure below reaches neither.
const queryEmbedFailureOutcome = () =>
  failureCapture(
    { reason: 'call', detail: 'provider unreachable' },
    retrievalPartial({ stage: 'query_embed', queries: queryStack() }),
  )

const syncStageFailureOutcome = () =>
  failureCapture({ reason: 'init', detail: 'embedder session never came up' }, retrievalPartial())

// runRetrievalPass seats chapters.bundles before the rest of the pass, because
// chapters rank first to feed the happenings boost — so a KNN failure after
// that point genuinely reaches a populated chapters bundle and four empty
// ones (probe.md -> Failed captures, "KNN error").
const knnFailureOutcome = () =>
  failureCapture(
    { reason: 'call', detail: 'KNN blew up' },
    retrievalPartial({
      stage: 'knn',
      queries: queryStack(),
      bundles: { chapters: chapterBundle() },
    }),
  )

// The store's rows the views read; FLOOR_ENTITIES is retrieval's source-row side. Each row holds
// what only its own pricing branch prints: an equipped key, a listed parent, a last-seen place.
const FLOOR_WORLD: Entity[] = [
  makeEntity({
    id: 'e_scene',
    kind: 'character',
    name: 'Mira',
    description: 'a courier',
    state: {
      visual: { attire: 'a grey cloak' },
      inventory: [],
      equipped_items: ['e_key'],
      faction_id: 'e_hand',
    } as never,
  }),
  makeEntity({
    id: 'e_loc',
    kind: 'location',
    name: 'The drowned archive',
    description: 'half-flooded stacks',
    state: { parent_location_id: 'e_quarter', condition: 'silted to the knee' },
  }),
  makeEntity({
    id: 'e_quarter',
    kind: 'location',
    name: 'The Low Quarter',
    state: { parent_location_id: 'e_city' },
  }),
  makeEntity({
    id: 'e_city',
    kind: 'location',
    name: 'Vellis',
    state: { parent_location_id: null },
  }),
  makeEntity({
    id: 'e_always',
    kind: 'character',
    status: 'retired',
    injectionMode: 'always',
    name: 'The Warden',
    description: 'a ghost who still audits the ledgers',
    state: { current_location_id: 'e_quarter' } as never,
  }),
  makeEntity({
    id: 'e_hand',
    kind: 'faction',
    name: 'The Tidewardens',
    description: 'keepers of the sluices',
    state: { standing: 'dwindling since the great flood' },
  }),
  makeEntity({
    id: 'e_key',
    kind: 'item',
    name: 'Brass key',
    description: 'opens the sluice gate',
    state: { at_location_id: null, condition: 'tarnished' },
  }),
  makeEntity({
    id: 'e_lamp',
    kind: 'item',
    name: 'Lamp',
    state: { at_location_id: 'e_loc', condition: 'guttering' },
  }),
]

const sourceRow = (e: Entity): EntityRow => ({
  id: e.id,
  kind: e.kind,
  status: e.status,
  injectionMode: e.injectionMode,
  name: e.name,
  description: e.description,
})

const FLOOR_ENTITIES: EntityRow[] = FLOOR_WORLD.map(sourceRow)

const FLOOR_SCENE = { sceneEntities: ['e_scene'], currentLocationId: 'e_loc' }

const worldRowIn = (world: readonly Entity[], id: string): Entity => {
  const row = world.find((e) => e.id === id)
  if (row === undefined) throw new Error(`no fixture row ${id}`)
  return row
}
const worldRow = (id: string): Entity => worldRowIn(FLOOR_WORLD, id)

const FLOOR_LORE: LoreRow[] = [
  {
    id: 'l_always',
    title: 'The Flood Accord',
    body: 'Every archive keeps one drowned shelf.',
    injectionMode: 'always',
    priority: 50,
  },
]

const FLOOR_THREADS: ThreadRow[] = [
  {
    id: 't_active',
    status: 'active',
    injectionMode: 'auto',
    title: 'Find the missing ledger',
    description: 'Mira needs it before the tide returns',
  },
  {
    id: 't_always',
    status: 'pending',
    injectionMode: 'always',
    title: "The Warden's Contract",
    // Long enough to land on a token count distinct from every other branch —
    // active_thread and the original wording both priced to 13, which would
    // have let the two branches' formulas swap unnoticed.
    description: 'a debt owed across three generations',
  },
]

// The exact string each floor branch renders, shared by the payload assertion
// and by the drift check that renders the real bundled templates. Every count
// is distinct from every other's — a shared value would hide one branch's
// formula silently taking another's.
const FLOOR_TEXTS = {
  // Its held item's line is priced on that item's own row, the Holds label here.
  sceneEntity: '## Mira\na courier\nAttire: a grey cloak\nFaction: The Tidewardens\nHolds:',
  currentLocation:
    'The drowned archive — in The Low Quarter › Vellis: half-flooded stacks\nCondition: silted to the knee\nHere:',
  sceneFaction:
    'The Tidewardens: keepers of the sluices\nStanding: dwindling since the great flood\nMembers: Mira',
  heldItem: '- Brass key (equipped): opens the sluice gate. Condition: tarnished',
  looseItem: '- Lamp. Condition: guttering',
  activeThread: 'Find the missing ledger\nMira needs it before the tide returns',
  alwaysEntity: 'The Warden: a ghost who still audits the ledgers\nLocation: The Low Quarter',
  alwaysLore: 'The Flood Accord\nEvery archive keeps one drowned shelf.',
  alwaysThread: "The Warden's Contract (pending)\na debt owed across three generations",
}

// A four-slot pass: Q3 absent (no summary), one emitted Q4. The candidate's
// sims are aligned with it, so the capture is one production could write.
const emittedStack = () => queryStack({ emittedQueries: ['House Eldrin'] })

const emittedBundle = () =>
  rankPerType([{ ...loreCandidate, sims: [0.95, 0.9, null, 0.7] as const }], 'lore', 10_000, {
    params: RANKER_DEFAULTS,
    querySlots: emittedStack().slots,
    chapterRanges: new Map(),
    countTokens,
  })

const floorFixture = () =>
  buildStructuralFloor({
    entities: FLOOR_ENTITIES,
    lore: FLOOR_LORE,
    threads: FLOOR_THREADS,
    sceneEntityIds: FLOOR_SCENE.sceneEntities,
    currentLocationId: FLOOR_SCENE.currentLocationId,
    disabledPlaceIds: new Set(),
    storeEntities: FLOOR_WORLD,
  })

// The fixture world with `rows` replacing or joining its own, in the store's rows and in
// retrieval's alike: the floor reads names and descriptions off the one and views off the other.
const worldWith = (rows: readonly Entity[]): Entity[] => [
  ...new Map([...FLOOR_WORLD, ...rows].map((e) => [e.id, e])).values(),
]

const floorOver = (
  world: readonly Entity[],
  scene: { sceneEntities: string[]; currentLocationId: string | null } = FLOOR_SCENE,
) =>
  buildStructuralFloor({
    entities: world.map(sourceRow),
    lore: [],
    threads: [],
    sceneEntityIds: scene.sceneEntities,
    currentLocationId: scene.currentLocationId,
    disabledPlaceIds: new Set(),
    storeEntities: world,
  })

const floorRowsFor = (floor: StructuralFloor): StructuralFloorRow[] =>
  buildCapturePayload({
    ...identity,
    settings,
    params: RANKER_DEFAULTS,
    outcome: successCapture(retrievalSuccess({ floor })),
  }).structural_floor

const floorTokens = (floor: StructuralFloor) => {
  const rows = floorRowsFor(floor)
  return (id: string) => rows.filter((r) => r.target_id === id).map((r) => r.tokens)
}

describe('buildCapturePayload', () => {
  it('carries the documented light-mode field inventory', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    })

    expect(Object.keys(payload).sort()).toEqual([
      'action_excerpt',
      'action_id',
      'branch_id',
      'capture_mode',
      'capture_version',
      'captured_at',
      'chapter_number',
      'embedding_model_id',
      'entry_number',
      'failure_detail',
      'failure_reason',
      'failure_stage',
      'funnels',
      'keyword_injections',
      'params',
      'pools',
      'prompt_buffer_tokens',
      'queries',
      'scan_text',
      'stale_counts',
      'structural_floor',
      'target_entry_id',
      'tokenizer',
    ])
    expect(payload.params.ranker).toEqual(RANKER_DEFAULTS)
    expect(payload.tokenizer.encoding).toBe('o200k_base')
    expect(payload.pools.lore[0].vector).toBeUndefined()
  })

  it('files a keyword seat as an injection, never as a candidate', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({
          queries: queryStack(),
          keywordInjections: [
            {
              row: { kind: 'lore', id: 'l1', displayName: 'The Aetherium', renderedText: 'body' },
              terms: ['aetherium'],
              priority: 7,
              tokensEstimated: 42,
              seated: false,
            },
          ],
        }),
      ),
    })

    expect(payload.keyword_injections).toEqual([
      {
        target_kind: 'lore',
        target_id: 'l1',
        display_name: 'The Aetherium',
        terms: ['aetherium'],
        tokens_estimated: 42,
        seated: false,
        priority: 7,
      },
    ])
    expect(payload.pools.lore).toEqual([])
  })

  it('carries an empty injection list on a failed pass', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: syncStageFailureOutcome(),
    })

    expect(payload.keyword_injections).toEqual([])
  })

  it('stamps the capture identity fields from input, not swapped', () => {
    const payload = buildCapturePayload({
      branchId: 'br_1',
      targetEntryId: 'ent_1',
      actionId: 'act_9',
      entryNumber: 14,
      userAction: 'I draw the blade.',
      chapterNumber: 3,
      capturedAt: 1_700_000_000_123,
      settings,
      params: RANKER_DEFAULTS,
      promptBuffer: '',
      scanText: '',
      outcome: successCapture(),
    })

    expect(payload).toMatchObject({
      branch_id: 'br_1',
      target_entry_id: 'ent_1',
      action_id: 'act_9',
      entry_number: 14,
      action_excerpt: 'I draw the blade.',
      chapter_number: 3,
      captured_at: 1_700_000_000_123,
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      capture_mode: 'light',
      capture_version: 8,
    })
    // probe.md → What gets captured: the driving entry is always in the open region.
    expect('chapter_id' in payload).toBe(false)
  })

  it('does not alias the tokenizer constant or the input budgets object', () => {
    const outcome = successOutcome()
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(outcome),
    })

    expect(payload.tokenizer).toEqual(TOKENIZER_IDENTITY)
    expect(payload.tokenizer).not.toBe(TOKENIZER_IDENTITY)
    expect(payload.params.retrievalBudgets).toEqual(settings.retrievalBudgets)
    expect(payload.params.retrievalBudgets).not.toBe(settings.retrievalBudgets)
    expect(payload.params.keywordRetrieval).toEqual(settings.keywordRetrieval)
    expect(payload.params.keywordRetrieval).not.toBe(settings.keywordRetrieval)
    expect(payload.stale_counts).not.toBe(outcome.staleCounts)
  })

  // The shared outcome fixture's `selected` shorthand derives its own traces;
  // poolOf refuses a pool row without one, so a fixture that seated candidates
  // and left traces empty would describe a bundle no capture can carry.
  it('captures a bundle built from the shared fixture shorthand', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({ selected: { lore: [loreCandidate] }, queries: queryStack() }),
      ),
    })

    expect(payload.pools.lore.map((row) => row.target_id)).toEqual(['lo_1'])
  })

  it('maps a candidate trace field-for-field into the pool, light mode', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    })

    // Written out literally rather than re-derived from loreCandidate: that
    // would make a transposed or dropped field invisible.
    expect(payload.pools.lore[0]).toEqual({
      target_kind: 'lore',
      target_id: 'lo_1',
      display_name: 'The drowned archive',
      display_text: 'Ledgers are kept below the waterline, where the tide reads them first.',
      sims: [0.95, 0.9, 0.85],
      // (0.3*0.95 + 0.25*0.9 + 0.2*0.85) / (0.3 + 0.25 + 0.2).
      sim_blend: expect.closeTo(0.906667, 6),
      recency_factor: 1,
      pin_signal: 0.4,
      chapters_old: 3,
      kw_boost_value: 0.1,
      chapter_boost_applied: false,
      bypass_triggered: true,
      // sim_blend * pinBoost(1 + 0.25*0.4) + kw_boost_value.
      final_score: expect.closeTo(1.097333, 6),
      // Single candidate: MMR's first pick is lambdaDiv × score with no
      // diversity penalty (RANKER_DEFAULTS.lambdaDiv = 0.75).
      mmr_score: expect.closeTo(0.823, 6),
      mmr_rank: 0,
      selected: true,
      drop_reason: 'not_dropped',
      tokens_estimated: 20,
      embedding_stale: true,
    })
  })

  const emittedPayload = buildCapturePayload({
    ...identity,
    settings,
    params: RANKER_DEFAULTS,
    outcome: successCapture(
      retrievalSuccess({ bundles: { lore: emittedBundle() }, queries: emittedStack() }),
    ),
  })

  it('captures one query entry per slot, absent ones included', () => {
    // Q3 is absent here and still occupies a slot: the probe renders an absent
    // query rather than omitting it (memory-probe.md -> Queries tab).
    expect(emittedPayload.queries.map((q) => q.source)).toEqual([
      'user_action',
      'structural_digest',
      'piggyback_summary',
      'classifier_emitted',
    ])
    expect(emittedPayload.queries[2].text).toBe('')
    expect(emittedPayload.queries[3].text).toBe('House Eldrin')
  })

  // 0 is the best case (retrieval.md → Redundancy: it surfaced something the floor
  // didn't) — a falsy-collapsing `||` here would erase exactly that signal.
  it('keeps a zero redundancy ratio as 0 rather than collapsing it to null', () => {
    expect(emittedPayload.queries[3]).toMatchObject({ redundancy: 0, redundancy_k: 1 })
  })

  it('stores per-row sims as a list aligned with the query list', () => {
    const row = emittedPayload.pools.lore[0]
    expect(row.sims).toEqual([0.95, 0.9, null, 0.7])
    expect(row.sims).toHaveLength(emittedPayload.queries.length)
    expect(row).not.toHaveProperty('sim_q1')
  })

  it('carries each Q4 entry its redundancy ratio and the top-K it was measured over', () => {
    const stack = queryStack({ emittedQueries: ['marsh nobility'] })
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({
          queries: stack,
          queryRedundancy: [null, null, null, { ratio: 0.25, k: 400 }],
        }),
      ),
    })

    expect(payload.queries[3]).toMatchObject({
      source: 'classifier_emitted',
      redundancy: 0.25,
      redundancy_k: 400,
    })
  })

  it('leaves the fixed slots null on both redundancy fields', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({ queries: queryStack(), queryRedundancy: [null, null, null] }),
      ),
    })

    expect(payload.queries.slice(0, 3).map((q) => [q.redundancy, q.redundancy_k])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ])
  })

  // No stack on a sync-stage failure, so the payload falls back to ABSENT_QUERY_STACK's
  // three specs beside an empty measurement array — reading past the end must not yield undefined.
  it('nulls redundancy on a failed pass that never built a query stack', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: failureCapture({ reason: 'call', detail: 'sync blew up' }, retrievalPartial()),
    })

    expect(payload.queries).toHaveLength(3)
    expect(payload.queries.every((q) => q.redundancy === null && q.redundancy_k === null)).toBe(
      true,
    )
  })

  it('prices each query with the real tokenizer', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    })

    expect(payload.queries[0]).toEqual({
      text: 'Mira opens the ledger and reads the tide marks aloud.',
      token_count: 12,
      source: 'user_action',
      redundancy: null,
      redundancy_k: null,
    })
  })

  it('captures the success arm real stale counts, not constant zeros', () => {
    const outcome = retrievalSuccess({
      bundles: { lore: loreBundle() },
      queries: queryStack(),
      staleCounts: { entities: 1, lore: 3 },
    })

    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(outcome),
    })

    expect(payload.stale_counts).toEqual({
      entities: 1,
      lore: 3,
      happenings: 0,
      threads: 0,
      chapters: 0,
    })
  })

  it('stores candidate vectors in deep mode, and no query vector in either', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(undefined, 'deep'),
    })

    expect(payload.pools.lore[0].vector).toEqual([1, 0])
    expect(payload.queries.every((q) => !('vector' in q))).toBe(true)
  })

  it('sources a deep-mode candidate vector from the pool, not the selected set', () => {
    // Zero budget: the candidate is priced and ranked (not pre-filtered) but
    // dropped as candidate_too_large, so it lands in `pool` with a full trace
    // while `selected` is empty — the exact split that would hide its vector
    // if the mapping read `selected` instead of `pool`.
    const bundle = rankPerType([loreCandidate], 'lore', 0, {
      params: RANKER_DEFAULTS,
      querySlots,
      chapterRanges: new Map(),
      countTokens,
    })
    expect(bundle.pool.length).toBe(1)
    expect(bundle.selected.length).toBe(0)

    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({ bundles: { lore: bundle }, queries: queryStack() }),
        'deep',
      ),
    })

    expect(payload.pools.lore[0].selected).toBe(false)
    expect(payload.pools.lore[0].drop_reason).toBe('candidate_too_large')
    expect(payload.pools.lore[0].vector).toEqual([1, 0])
  })

  it('carries the reached partial state on a query-embed failure', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: queryEmbedFailureOutcome(),
    })

    expect(payload.queries[0].text).not.toBe('')
    expectEmptyPools(payload)
    expect(payload.stale_counts.lore).toBe(0)
  })

  it('captures nothing but empty queries and zeroed funnels on a sync-stage failure', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: syncStageFailureOutcome(),
    })

    expect(payload.queries).toEqual([
      { text: '', token_count: 0, source: 'user_action', redundancy: null, redundancy_k: null },
      {
        text: '',
        token_count: 0,
        source: 'structural_digest',
        redundancy: null,
        redundancy_k: null,
      },
      {
        text: '',
        token_count: 0,
        source: 'piggyback_summary',
        redundancy: null,
        redundancy_k: null,
      },
    ])
    expectEmptyPools(payload)
    expect(payload.structural_floor).toEqual([])
  })

  it('captures a populated chapters bundle and four empty ones on a KNN failure', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: knnFailureOutcome(),
    })

    expect(payload.pools.chapters).toHaveLength(1)
    expect(payload.pools.chapters[0].target_id).toBe('ch_1')
    expect(payload.funnels.chapters.pool_size).toBe(1)
    expectEmptyPools(payload, ['chapters'])
  })

  it('carries the scan surface the keyword pathway matched against', () => {
    // The scan surface is defined independently of the queries, so without it a
    // kw_boost_value has no readable cause anywhere in the capture.
    const payload = buildCapturePayload({
      ...identity,
      scanText: 'I draw the blade.\nThe Veilstone hummed.',
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    })

    expect(payload.scan_text).toBe('I draw the blade.\nThe Veilstone hummed.')
    expect(payload.queries.map((q) => q.text)).not.toContain(payload.scan_text)
  })

  it('captures the scan surface in deep mode too, since kw_boost fires in both', () => {
    const payload = buildCapturePayload({
      ...identity,
      scanText: 'The Veilstone hummed.',
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(undefined, 'deep'),
    })

    expect(payload.scan_text).toBe('The Veilstone hummed.')
  })

  it('prices the prompt buffer as one number, and has no failure reason on a good pass', () => {
    const promptBuffer = 'The keep stands. '.repeat(80)
    const payload = buildCapturePayload({
      ...identity,
      promptBuffer,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(retrievalSuccess({ floor: floorFixture() })),
    })

    expect(payload.prompt_buffer_tokens).toBe(countTokens(promptBuffer))
    // The floor rows price only the must-inject set; the buffer is the term
    // they cannot express (probe.md → Structural floor).
    expect(payload.structural_floor.some((r) => r.tokens === payload.prompt_buffer_tokens)).toBe(
      false,
    )
    expect(payload.failure_reason).toBeNull()
  })

  it('carries the failure reason so a payload alone can refuse simulation', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: queryEmbedFailureOutcome(),
    })

    expect(payload.failure_reason).toBe('call')
  })

  it('writes all three failure fields null on a good pass', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    })

    expect(payload).toMatchObject({
      failure_reason: null,
      failure_stage: null,
      failure_detail: null,
    })
  })

  it("writes a failure's reason, its stage and its detail", () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: knnFailureOutcome(),
    })

    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'knn',
      failure_detail: 'KNN blew up',
    })
  })

  // Late enough that every part is there: an early failure can't tell a dropped part from an
  // unreached one (probe.md → Failed captures).
  it('carries all a late failure reached: queries, redundancy, floor, pools and injections', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: failureCapture(
        { reason: 'unexpected', detail: 'ranker gave up' },
        retrievalPartial({
          stage: 'rank_all',
          queries: queryStack({ emittedQueries: ['marsh nobility'] }),
          queryRedundancy: [null, null, null, { ratio: 0.25, k: 400 }],
          floor: floorFixture(),
          bundles: { chapters: chapterBundle() },
          keywordInjections: [
            {
              row: { kind: 'lore', id: 'l1', displayName: 'The Aetherium', renderedText: 'body' },
              terms: ['aetherium'],
              priority: 7,
              tokensEstimated: 42,
              seated: false,
            },
          ],
        }),
      ),
    })

    expect(payload.failure_reason).toBe('unexpected')
    expect(payload.queries[3]).toMatchObject({
      text: 'marsh nobility',
      redundancy: 0.25,
      redundancy_k: 400,
    })
    expect(payload.structural_floor.map((r) => r.target_id)).toContain('e_scene')
    expect(payload.pools.chapters.map((r) => r.target_id)).toEqual(['ch_1'])
    expect(payload.funnels.chapters).toMatchObject({ pool_size: 1, selected_count: 1 })
    expect(payload.keyword_injections.map((i) => i.target_id)).toEqual(['l1'])
  })

  it('stores the detail through captureFailureDetail, never raw', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: failureCapture({ reason: 'unexpected', detail: ' \n ' }, { stage: 'pre_read' }),
    })

    expect(payload.failure_detail).toBe('unknown error')
  })

  // probe.md → Failed captures: a resolve failure reached nothing, and its story may name no model.
  it('writes the absent slots and nothing else for a pass that never started', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: failureCapture(
        { reason: 'init', detail: 'embedder not configured: no-model' },
        { stage: 'resolve' },
        null,
      ),
    })

    expect(payload.queries.map((q) => [q.source, q.text, q.redundancy, q.redundancy_k])).toEqual([
      ['user_action', '', null, null],
      ['structural_digest', '', null, null],
      ['piggyback_summary', '', null, null],
    ])
    expect(payload.structural_floor).toEqual([])
    expect(payload.keyword_injections).toEqual([])
    expectEmptyPools(payload)
    expect(payload.stale_counts).toEqual({
      entities: 0,
      lore: 0,
      happenings: 0,
      threads: 0,
      chapters: 0,
    })
    expect(payload).toMatchObject({
      embedding_model_id: null,
      failure_reason: 'init',
      failure_stage: 'resolve',
      failure_detail: 'embedder not configured: no-model',
    })
  })

  it('maps each funnel field to its own slot', () => {
    // Five values that share no pair: the funnel is the probe's headline
    // diagnostic, and any fixture whose counts coincide lets a transposed
    // field (tokens_used for type_budget, pool_size for pre_filtered_size)
    // read as correct.
    const funnel = {
      poolSize: 9,
      preFilteredSize: 7,
      selectedCount: 3,
      tokensUsed: 145,
      typeBudget: 600,
    }

    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(
        retrievalSuccess({
          bundles: { chapters: { selected: [], traces: [], funnel, pool: [] } },
        }),
      ),
    })

    expect(payload.funnels.chapters).toEqual({
      pool_size: 9,
      pre_filtered_size: 7,
      selected_count: 3,
      tokens_used: 145,
      type_budget: 600,
    })
  })

  it('emits one structural-floor row per seat: scene, location, faction, held and loose items, threads, pins', () => {
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(retrievalSuccess({ floor: floorFixture() })),
    })

    // Priced through the real tokenizer as an independent oracle; the strings
    // themselves are pinned against the bundled templates below.
    const expected: StructuralFloorRow[] = [
      {
        target_kind: 'entity',
        target_id: 'e_scene',
        display_name: 'Mira',
        source: 'scene_entity',
        tokens: countTokens(FLOOR_TEXTS.sceneEntity),
      },
      {
        target_kind: 'entity',
        target_id: 'e_loc',
        display_name: 'The drowned archive',
        source: 'current_location',
        tokens: countTokens(FLOOR_TEXTS.currentLocation),
      },
      {
        target_kind: 'entity',
        target_id: 'e_hand',
        display_name: 'The Tidewardens',
        source: 'scene_faction',
        tokens: countTokens(FLOOR_TEXTS.sceneFaction),
      },
      {
        target_kind: 'entity',
        target_id: 'e_key',
        display_name: 'Brass key',
        source: 'held_item',
        tokens: countTokens(FLOOR_TEXTS.heldItem),
      },
      {
        target_kind: 'entity',
        target_id: 'e_lamp',
        display_name: 'Lamp',
        source: 'loose_item',
        tokens: countTokens(FLOOR_TEXTS.looseItem),
      },
      {
        target_kind: 'thread',
        target_id: 't_active',
        display_name: 'Find the missing ledger',
        source: 'active_thread',
        tokens: countTokens(FLOOR_TEXTS.activeThread),
      },
      {
        target_kind: 'entity',
        target_id: 'e_always',
        display_name: 'The Warden',
        source: 'always',
        tokens: countTokens(FLOOR_TEXTS.alwaysEntity),
      },
      {
        target_kind: 'lore',
        target_id: 'l_always',
        display_name: 'The Flood Accord',
        source: 'always',
        tokens: countTokens(FLOOR_TEXTS.alwaysLore),
      },
      {
        target_kind: 'thread',
        target_id: 't_always',
        display_name: "The Warden's Contract",
        source: 'always',
        tokens: countTokens(FLOOR_TEXTS.alwaysThread),
      },
    ]
    expect(payload.structural_floor).toEqual(expected)
    // Every seat the floor has: the three pins share `always`, told apart by target_kind.
    expect(new Set(payload.structural_floor.map((r) => r.source))).toEqual(
      new Set(STRUCTURAL_FLOOR_SOURCES),
    )

    const tokenCounts = payload.structural_floor.map((r) => r.tokens)
    expect(new Set(tokenCounts).size).toBe(tokenCounts.length)
  })
})

// payload.ts reimplements the Liquid render formulas by hand, so the assertion
// above alone pins them only against themselves. Rendering the real bundled
// templates over the same floor is what makes template drift fail a test.
function renderFloor(
  piggybackFires: boolean,
  { floor = floorFixture(), world = FLOOR_WORLD, sceneEntities = FLOOR_SCENE.sceneEntities } = {},
): string {
  const pack: Pack = {
    templates: { t: { group: 'generationContext', ...PER_TURN_NARRATIVE } },
    macros: {
      ...bundledPack.macros,
      [MACRO_IDS.outputFormatNarrative]: { group: 'staticContent', source: 'FMT' },
    },
  }
  // What generation-context hands the template: every row with its view.
  const withState = <T extends { id: string; kind: EntityRow['kind'] }>(rows: readonly T[]) =>
    rows.map((e) => ({ ...e, state: floor.views.of(e.id, e.kind) }))
  return renderWith(createEngine(pack), 't', {
    definition: { mode: 'adventure', genre: { promptBody: '' }, tone: { promptBody: '' } },
    entries: [],
    entities: withState(world.map(sourceRow)),
    sceneEntities,
    structuralLocation: floor.currentLocation ? withState([floor.currentLocation])[0] : null,
    currentLocationChain: floor.currentLocation
      ? listedAncestorNames(floor.currentLocation.id, world)
      : [],
    structuralActiveThreads: floor.activeThreads,
    structuralPinnedEntities: withState(floor.alwaysEntities),
    structuralSceneFactions: withState(floor.sceneFactions),
    structuralPinnedLore: floor.alwaysLore,
    structuralPinnedThreads: floor.alwaysThreads,
    // As generation-context builds it: every item lying here, whatever else the floor seated it as.
    looseItems: withState(
      floor.currentLocation
        ? floor.views
            .looseAt(floor.currentLocation.id)
            .map((id) => sourceRow(worldRowIn(world, id)))
        : [],
    ),
    retrievedEntities: [],
    retrievedLore: [],
    retrievedHappenings: [],
    retrievedThreads: [],
    retrievedChapters: [],
    locationIds: [],
    piggybackFires,
  }).user
}

// The scene list skips an item its in-scene holder lists, or one lying here, so the probe prices
// such a seat as that one line, never also as a scene row.
it('prices an in-scene item its holder lists, or one lying here, as its one line', () => {
  // A two-line description, which only the loose line folds onto one: in one line each, the
  // lamp's two renderings tokenize alike. The key's are apart already, by its `(equipped)`.
  const world = worldWith([
    { ...worldRow('e_lamp'), description: 'a hooded lantern\nits glass cracked' },
  ])
  const tokensOf = floorTokens(
    floorOver(world, { ...FLOOR_SCENE, sceneEntities: ['e_scene', 'e_key', 'e_lamp'] }),
  )
  const held = '- Brass key (equipped): opens the sluice gate. Condition: tarnished'
  expect(countTokens(held)).not.toBe(
    countTokens('## Brass key\nopens the sluice gate\nCondition: tarnished'),
  )
  expect(tokensOf('e_key')).toEqual([countTokens(held)])
  const loose = '- Lamp: a hooded lantern its glass cracked. Condition: guttering'
  expect(countTokens(loose)).not.toBe(
    countTokens('## Lamp\na hooded lantern\nits glass cracked\nCondition: guttering'),
  )
  expect(tokensOf('e_lamp')).toEqual([countTokens(loose)])
})

const KAEL_HOLDING_A_COIN: Entity[] = [
  makeEntity({
    id: 'e_kael',
    kind: 'character',
    name: 'Kael',
    state: { inventory: [], equipped_items: ['e_coin'] } as never,
  }),
  makeEntity({
    id: 'e_coin',
    kind: 'item',
    name: 'Silver coin',
    description: 'stamped with a drowned crown',
    state: { at_location_id: null },
  }),
]

const KEY_LYING_HERE: Entity[] = [
  { ...worldRow('e_key'), state: { at_location_id: 'e_loc', condition: 'tarnished' } },
]

// The source is the line the template prints an item as: a Holds line first, then Here:, and a
// scene block of its own only when neither lists it.
it.each<[string, Entity[], string[], string, StructuralFloorSource]>([
  ['an in-scene holder lists', [], ['e_scene', 'e_key'], 'e_key', 'held_item'],
  [
    'two in-scene holders list',
    [
      makeEntity({
        id: 'e_kael',
        kind: 'character',
        name: 'Kael',
        state: { inventory: ['e_key'], equipped_items: [] } as never,
      }),
    ],
    ['e_scene', 'e_kael', 'e_key'],
    'e_key',
    'held_item',
  ],
  ['lying here', [], ['e_scene', 'e_lamp'], 'e_lamp', 'loose_item'],
  ['both held and lying here', KEY_LYING_HERE, ['e_scene', 'e_key'], 'e_key', 'held_item'],
  ['held and lying here, off the scene list', KEY_LYING_HERE, ['e_scene'], 'e_key', 'held_item'],
  [
    'lying somewhere else',
    [{ ...worldRow('e_lamp'), state: { at_location_id: 'e_quarter', condition: 'guttering' } }],
    ['e_scene', 'e_lamp'],
    'e_lamp',
    'scene_entity',
  ],
  [
    'no in-scene holder lists and none lies here',
    KAEL_HOLDING_A_COIN,
    ['e_scene', 'e_coin'],
    'e_coin',
    'scene_entity',
  ],
])('tags an item %s by the line it renders as', (_case, rows, sceneEntities, id, source) => {
  const world = worldWith(rows)
  const seats = floorRowsFor(floorOver(world, { ...FLOOR_SCENE, sceneEntities })).filter(
    (r) => r.target_id === id,
  )

  expect(seats).toEqual([
    expect.objectContaining({ display_name: worldRowIn(world, id).name, source }),
  ])
})

// With no current location, an unplaced item's missing location must not match it.
it('tags an unplaced in-scene item as a scene row when there is no current location', () => {
  const world = worldWith([
    { ...worldRow('e_lamp'), state: { at_location_id: null, condition: 'guttering' } },
  ])
  const scene = { sceneEntities: ['e_scene', 'e_lamp'], currentLocationId: null }
  const seats = floorRowsFor(floorOver(world, scene)).filter((r) => r.target_id === 'e_lamp')

  expect(seats).toEqual([expect.objectContaining({ source: 'scene_entity' })])
})

// An older write can leave one item with two holders, and each in-scene holder's Holds lists it.
it.each([
  ['held', ['e_scene', 'e_kael']],
  ['held and in scene', ['e_scene', 'e_kael', 'e_key']],
])('prices an item two in-scene holders list, %s, once per listing', (_case, sceneEntities) => {
  const world = worldWith([
    makeEntity({
      id: 'e_kael',
      kind: 'character',
      name: 'Kael',
      state: { inventory: ['e_key'], equipped_items: [] } as never,
    }),
  ])
  const floor = floorOver(world, { ...FLOOR_SCENE, sceneEntities })
  const listings = [
    '- Brass key (equipped): opens the sluice gate. Condition: tarnished',
    '- Brass key: opens the sluice gate. Condition: tarnished',
  ]

  const rendered = renderFloor(false, { floor, world, sceneEntities })
  for (const line of listings) expect(rendered).toContain(`\n${line}\n`)
  expect(rendered).not.toContain('## Brass key')
  expect(floorTokens(floor)('e_key')).toEqual([
    countTokens(listings[0]!) + countTokens(listings[1]!),
  ])
})

// An older write can also leave a held item lying here, and `Here:` lists it beside the Holds line.
it.each([
  ['held', ['e_scene']],
  ['held and in scene', ['e_scene', 'e_key']],
])('prices a held item lying here, %s, under Holds and Here both', (_case, sceneEntities) => {
  const world = worldWith([
    { ...worldRow('e_key'), state: { at_location_id: 'e_loc', condition: 'tarnished' } },
  ])
  const floor = floorOver(world, { ...FLOOR_SCENE, sceneEntities })
  const held = '- Brass key (equipped): opens the sluice gate. Condition: tarnished'
  const loose = '- Brass key: opens the sluice gate. Condition: tarnished'

  const rendered = renderFloor(false, { floor, world, sceneEntities })
  expect(rendered).toContain(`Holds:\n${held}\n`)
  expect(rendered).toContain(`Here:\n${loose}\n`)
  expect(floorTokens(floor)('e_key')).toEqual([countTokens(held) + countTokens(loose)])
})

// Held items are seated off the in-scene holders' Holds, so one none lists has no line to price.
it('refuses to price a held item no in-scene holder lists', () => {
  const floor = { ...floorFixture(), heldItems: [sourceRow(worldRow('e_lamp'))] }

  expect(() =>
    buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(retrievalSuccess({ floor })),
    }),
  ).toThrow('held item e_lamp has no in-scene holder listing it')
})

// Its holder isn't in the scene, so no Holds lists it and the scene list does.
it('prices an in-scene item an off-scene character holds as its scene row', () => {
  const world = worldWith([
    makeEntity({
      id: 'e_kael',
      kind: 'character',
      name: 'Kael',
      state: { inventory: [], equipped_items: ['e_coin'] } as never,
    }),
    makeEntity({
      id: 'e_coin',
      kind: 'item',
      name: 'Silver coin',
      description: 'stamped with a drowned crown',
      state: { at_location_id: null },
    }),
  ])
  const sceneEntities = ['e_scene', 'e_coin']
  const floor = floorOver(world, { ...FLOOR_SCENE, sceneEntities })
  const row = '## Silver coin\nstamped with a drowned crown'

  expect(renderFloor(false, { floor, world, sceneEntities })).toContain(`\n${row}\n`)
  expect(countTokens(row)).not.toBe(
    countTokens('- Silver coin (equipped): stamped with a drowned crown'),
  )
  expect(floorTokens(floor)('e_coin')).toEqual([countTokens(row)])
})

describe('structural-floor formulas match the templates that render them', () => {
  it.each(Object.entries(FLOOR_TEXTS))('renders the %s row verbatim', (_branch, text) => {
    expect(renderFloor(false)).toContain(text)
  })

  // `!= blank` drops a whitespace-only description, separator and all.
  it('prices a whitespace-only current-location description as absent', () => {
    const world = worldWith([{ ...worldRow('e_loc'), description: ' \n ' }])
    const floor = floorOver(world)
    const text =
      'The drowned archive — in The Low Quarter › Vellis\nCondition: silted to the knee\nHere:'

    expect(renderFloor(false, { floor, world })).toContain(`# Current location\n\n${text}\n`)
    expect(floorTokens(floor)('e_loc')).toEqual([countTokens(text)])
  })

  it('prices the chain without an ancestor the map leaves out', () => {
    const world = worldWith([{ ...worldRow('e_quarter'), injectionMode: 'disabled' }])
    const floor = floorOver(world)
    const text =
      'The drowned archive — in Vellis: half-flooded stacks\nCondition: silted to the knee\nHere:'

    expect(renderFloor(false, { floor, world })).toContain(`# Current location\n\n${text}\n`)
    expect(floorTokens(floor)('e_loc')).toEqual([countTokens(text)])
  })

  // The gap probe.md → Structural floor records: piggyback firing is decided
  // after retrieval, so a capture cannot know it, and the entity rows below,
  // held and loose items included, are priced without the id affix a piggyback turn adds.
  it('undercounts the entity rows on a piggyback turn', () => {
    const rendered = renderFloor(true)
    const payload = buildCapturePayload({
      ...identity,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(retrievalSuccess({ floor: floorFixture() })),
    })
    const tokensOf = (id: string) =>
      payload.structural_floor.find((r) => r.target_id === id)?.tokens

    for (const [id, affixed] of [
      [
        'e_scene',
        '## Mira [e_scene]\na courier\nAttire: a grey cloak\nFaction: The Tidewardens\nHolds:',
      ],
      [
        'e_loc',
        '[e_loc] The drowned archive — in The Low Quarter › Vellis: half-flooded stacks\nCondition: silted to the knee\nHere:',
      ],
      [
        'e_hand',
        '[e_hand] The Tidewardens: keepers of the sluices\nStanding: dwindling since the great flood\nMembers: Mira',
      ],
      ['e_key', '- [e_key] Brass key (equipped): opens the sluice gate. Condition: tarnished'],
      ['e_lamp', '- [e_lamp] Lamp. Condition: guttering'],
      [
        'e_always',
        '[e_always] The Warden: a ghost who still audits the ledgers\nLocation: The Low Quarter',
      ],
    ]) {
      expect(rendered).toContain(affixed)
      expect(tokensOf(id!)).toBeLessThan(countTokens(affixed!))
    }

    // The three non-entity branches carry no affix, so they stay exact.
    expect(rendered).toContain(FLOOR_TEXTS.activeThread)
    expect(rendered).toContain(FLOOR_TEXTS.alwaysLore)
    expect(rendered).toContain(FLOOR_TEXTS.alwaysThread)
  })
})

// Captures persist these names, and probe.md → Failed captures fixes the set and the order.
describe('capture failure taxonomy', () => {
  it('names the three reasons, a cancel not among them', () => {
    expect(CAPTURE_FAILURE_REASONS).toEqual(['init', 'call', 'unexpected'])
  })

  it('names the stages in execution order', () => {
    expect(CAPTURE_FAILURE_STAGES).toEqual([
      'resolve',
      'pre_read',
      'sync',
      'source_load',
      'floor_queries',
      'query_embed',
      'knn',
      'rank_chapters',
      'happenings_pool',
      'rank_all',
    ])
  })
})

describe('captureFailureDetail', () => {
  const SECRET = 'sk-probe-0123456789abcdef'

  afterEach(() => {
    __resetHttpCallKnownSecrets()
  })

  it.each<[string, unknown]>([
    ['an empty message', new Error('')],
    ['a whitespace-only message', new Error(' \n\t ')],
    ['an empty thrown string', ''],
  ])('reads %s as unknown error', (_label, source) => {
    expect(captureFailureDetail(source)).toBe('unknown error')
  })

  it("trims an Error's message", () => {
    expect(captureFailureDetail(new Error('  socket hang up \n'))).toBe('socket hang up')
  })

  it('takes a thrown non-Error as its text', () => {
    expect(captureFailureDetail('nope')).toBe('nope')
  })

  it('spells out a thrown plain object rather than [object Object]', () => {
    expect(captureFailureDetail({ code: 'E_GONE' })).toBe('{"code":"E_GONE"}')
  })

  it("reads a failed query as its cause, not as drizzle's own message", () => {
    const locked = new Error('SQLITE_BUSY: database is locked')

    expect(captureFailureDetail(new DrizzleQueryError('select 1', ['Mira'], locked))).toBe(
      'SQLITE_BUSY: database is locked',
    )
  })

  it("redacts a secret in a failed query's cause", () => {
    registerProviderSecrets({ apiKey: SECRET })
    const refused = new Error(`near "${SECRET}": syntax error`)

    expect(captureFailureDetail(new DrizzleQueryError('select 1', [], refused))).toBe(
      'near "***": syntax error',
    )
  })

  it('keeps the message of a failed query with no cause', () => {
    expect(captureFailureDetail(new DrizzleQueryError('select 1', ['Mira']))).toBe(
      'Failed query: select 1\nparams: Mira',
    )
  })

  it("keeps any other error's own message over its cause's", () => {
    const error = new Error('no scene source', { cause: new Error('database is locked') })

    expect(captureFailureDetail(error)).toBe('no scene source')
  })

  it('keeps a message of exactly 1,000 characters whole', () => {
    const message = 'x'.repeat(1_000)

    expect(captureFailureDetail(new Error(message))).toBe(message)
  })

  // 1,001 UTF-16 units: a cap that read `length` would cut it.
  it('keeps a message of exactly 1,000 code points whole when one is a surrogate pair', () => {
    const message = `${'x'.repeat(999)}😀`

    expect(captureFailureDetail(new Error(message))).toBe(message)
  })

  it('counts the cap after the trim', () => {
    expect(captureFailureDetail(new Error(`${'x'.repeat(1_000)}\n`))).toBe('x'.repeat(1_000))
  })

  it('caps a 1,001-character message at 1,000 characters ending in an ellipsis', () => {
    const detail = captureFailureDetail(new Error('x'.repeat(1_001)))

    expect(detail).toHaveLength(1_000)
    expect(detail).toBe(`${'x'.repeat(999)}…`)
  })

  it('cuts at a code point, never inside a surrogate pair', () => {
    expect(captureFailureDetail(`${'x'.repeat(998)}😀yy`)).toBe(`${'x'.repeat(998)}😀…`)
  })

  it('redacts a registered provider secret', () => {
    registerProviderSecrets({ apiKey: SECRET })

    expect(captureFailureDetail(new Error(`401 for key ${SECRET}`))).toBe('401 for key ***')
  })

  // Under the substring pass's length floor, only the URL pass can hide it.
  it('redacts a short key inside a URL', () => {
    registerProviderSecrets({ apiKey: 'abc' })

    expect(captureFailureDetail(new Error('failed: https://a.test/v1?api_key=abc'))).toBe(
      'failed: https://a.test/v1?api_key=***',
    )
  })

  // Capped first, the key would be cut at the limit into a fragment no substring pass matches.
  it('redacts before the cap, so a secret across the cut leaves no fragment', () => {
    registerProviderSecrets({ apiKey: SECRET })

    const detail = captureFailureDetail(new Error(`${'x'.repeat(990)}${SECRET} tail`))

    expect(detail).toBe(`${'x'.repeat(990)}*** tail`)
    expect(detail).not.toContain(SECRET.slice(0, 6))
  })
})

describe("the story's keyword setting", () => {
  it('carries keywordRetrieval whole, cascade and scan depth included', () => {
    // Unlike the fixture's in every field, so a snapshot of anything but the input can't agree.
    const keywordRetrieval = {
      mode: 'inject' as const,
      budgetShare: 0.25,
      scanEntries: 4,
      cascade: true,
      cascadeMaxDepth: 3,
    }
    const payload = buildCapturePayload({
      ...identity,
      settings: { ...settings, keywordRetrieval },
      params: RANKER_DEFAULTS,
      outcome: successCapture(successOutcome()),
    })

    expect(payload.params.keywordRetrieval).toEqual(keywordRetrieval)
  })
})

// probe.md → What gets captured: the user action's first 120 characters, as code points.
describe('the action excerpt', () => {
  const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

  const excerptOf = (userAction: string | null): string =>
    buildCapturePayload({
      ...identity,
      userAction,
      settings,
      params: RANKER_DEFAULTS,
      outcome: successCapture(),
    }).action_excerpt

  it('is empty when the turn has no action of its own', () => {
    expect(excerptOf(null)).toBe('')
  })

  it('keeps the first 120 code points of a longer action', () => {
    const action = 'The tide came in early. '.repeat(9).slice(0, 200)

    const excerpt = excerptOf(action)

    expect(Array.from(excerpt)).toHaveLength(120)
    expect(excerpt).toBe(action.slice(0, 120))
  })

  it('returns a shorter action whole', () => {
    expect(excerptOf('I draw the blade.')).toBe('I draw the blade.')
  })

  it('keeps the whitespace an action opens and closes with', () => {
    expect(excerptOf('\n  I draw the blade. \n')).toBe('\n  I draw the blade. \n')
  })

  it('keeps an emoji at the 120th code point whole, leaving no lone surrogate', () => {
    const lead = 'The tide came in early. '.repeat(5).slice(0, 119)

    const excerpt = excerptOf(`${lead}🌊 and the hall flooded behind her.`)

    expect(excerpt).toBe(`${lead}🌊`)
    expect(LONE_SURROGATE.test(excerpt)).toBe(false)
  })

  it('counts an emoji before the cut as one code point, not two units', () => {
    const action = `🌊 ${'The tide came in early. '.repeat(9)}`

    // The emoji is two UTF-16 units, so 120 code points end one unit past 120.
    expect(excerptOf(action)).toBe(action.slice(0, 121))
  })
})

const NO_VIEWS = buildEntityViews([], { sceneEntities: [], currentLocationId: null })

// What each row was at capture time, which no score says (probe.md → What gets captured).
describe('what a captured candidate was', () => {
  const shared = (id: string, renderedText: string) => ({
    id,
    displayName: id,
    renderedText,
    sims: [0.82, 0.74, 0.69],
    vector: Float32Array.from([1, 0]),
    chaptersOld: 0,
    pinSignal: 0,
    keywordHits: [],
    embeddingStale: false,
  })
  const entity = (
    id: string,
    renderedText: string,
    kind: 'location' | 'item',
    status: Entity['status'],
  ): Candidate => ({
    ...shared(id, renderedText),
    kind: 'entity',
    entity: {
      ...NO_VIEWS.kinded(id, kind),
      name: id,
      description: null,
      status,
    },
  })

  const POOLS: Record<RetrievalType, readonly Candidate[]> = {
    entities: [
      entity('en_hollow', 'The Hollow: a sunken vale where the river pools.', 'location', 'staged'),
      entity('en_key', 'The brass key: it opens the sluice gate.', 'item', 'retired'),
    ],
    lore: [
      {
        ...shared('lo_accord', 'The Flood Accord\nEvery archive keeps one drowned shelf.'),
        kind: 'lore',
      },
    ],
    happenings: [
      {
        ...shared('hp_bell', 'The bell rang twice before the tide reached the gate.'),
        kind: 'happening',
        commonKnowledge: false,
        occurredAtEntryId: null,
        awarenessIds: [],
      },
    ],
    threads: [
      {
        ...shared('th_debt', 'The debt (resolved)\nPaid in full at the sluice gate.'),
        kind: 'thread',
        status: 'resolved',
      },
      {
        ...shared('th_toll', 'The toll (failed)\nNobody came to collect it.'),
        kind: 'thread',
        status: 'failed',
      },
    ],
    chapters: [
      {
        ...shared('ch_three', 'Chapter Three\nThe archive flooded to the second shelf.\nloss'),
        kind: 'chapter',
        chapterNumber: 3,
      },
      {
        ...shared('ch_five', 'Chapter Five\nThe rolls were carried upstairs.\nresolve'),
        kind: 'chapter',
        chapterNumber: 5,
      },
    ],
  }

  const rank = (type: RetrievalType, params: RankerParams = RANKER_DEFAULTS) =>
    rankPerType(POOLS[type], type, 10_000, {
      params,
      querySlots,
      chapterRanges: new Map(),
      countTokens,
    })

  const capture = () =>
    buildCapturePayload({
      ...identity,
      params: RANKER_DEFAULTS,
      settings,
      outcome: successCapture(
        retrievalSuccess({
          queries: queryStack(),
          bundles: {
            entities: rank('entities'),
            lore: rank('lore'),
            happenings: rank('happenings'),
            threads: rank('threads'),
            chapters: rank('chapters'),
          },
        }),
      ),
    })

  const rowOf = (type: RetrievalType, id: string) => {
    const row = capture().pools[type].find((r) => r.target_id === id)
    if (row === undefined) throw new Error(`no ${type} row ${id} was captured`)
    return row
  }

  // Key presence, not value: toEqual reads an absent key and one set to undefined alike.
  const keysOf = (type: RetrievalType, id: string) => {
    const row = rowOf(type, id)
    return {
      entity_kind: 'entity_kind' in row,
      status: 'status' in row,
      chapter_number: 'chapter_number' in row,
    }
  }

  it.each([
    ['en_hollow', 'location', 'staged'],
    ['en_key', 'item', 'retired'],
  ])("records an entity row's kind and status (%s)", (id, kind, status) => {
    expect(rowOf('entities', id)).toMatchObject({ entity_kind: kind, status })
    expect(keysOf('entities', id)).toEqual({
      entity_kind: true,
      status: true,
      chapter_number: false,
    })
  })

  it.each([
    ['th_debt', 'resolved'],
    ['th_toll', 'failed'],
  ])("records a thread row's status alone (%s)", (id, status) => {
    expect(rowOf('threads', id)).toMatchObject({ status })
    expect(keysOf('threads', id)).toEqual({
      entity_kind: false,
      status: true,
      chapter_number: false,
    })
  })

  it.each([
    ['ch_three', 3],
    ['ch_five', 5],
  ])("records a chapter row's number alone (%s)", (id, number) => {
    expect(rowOf('chapters', id)).toMatchObject({ chapter_number: number })
    expect(keysOf('chapters', id)).toEqual({
      entity_kind: false,
      status: false,
      chapter_number: true,
    })
  })

  // A cut row loses its text and its cost, never what it was.
  it.each<[RetrievalType, string, Record<string, string>]>([
    ['entities', 'en_key', { target_kind: 'entity', entity_kind: 'item', status: 'retired' }],
    ['threads', 'th_toll', { target_kind: 'thread', status: 'failed' }],
  ])('records what a pre-filtered %s row was (%s)', (type, id, was) => {
    const payload = buildCapturePayload({
      ...identity,
      params: RANKER_DEFAULTS,
      settings,
      outcome: successCapture(
        retrievalSuccess({
          queries: queryStack(),
          bundles: { [type]: rank(type, { ...RANKER_DEFAULTS, preFilterTopN: 1 }) },
        }),
      ),
    })

    expect(payload.pools[type].find((r) => r.target_id === id)).toMatchObject({
      ...was,
      drop_reason: 'pre_filtered',
    })
  })

  it.each<[RetrievalType, string]>([
    ['lore', 'lo_accord'],
    ['happenings', 'hp_bell'],
  ])('records none of the three on a %s row', (type, id) => {
    expect(keysOf(type, id)).toEqual({
      entity_kind: false,
      status: false,
      chapter_number: false,
    })
  })
})
