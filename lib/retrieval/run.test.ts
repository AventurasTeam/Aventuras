import { afterEach, describe, expect, it, vi } from 'vitest'

import { RETRIEVAL_STAGES, type EmbeddedFieldRow, type RetrievalStage } from '@/lib/db'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '@/lib/embedder'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import { countTokens } from '@/lib/tokens'

import { KNN_K, RANKER_DEFAULTS } from './constants'
import { buildKeywordInjections } from './injection'
import { entityNameIndexFrom } from './name-index'
import { buildStructuralFloor } from './pools'
import { buildQueryStack, distributeQueryVectors } from './queries'
import { rankAll, rankPerType } from './ranker'
import {
  RetrievalFaultError,
  runRetrieval,
  type RetrievalDeps,
  type RetrievalOutcome,
  type RetrievalParams,
  type RetrievalSuccess,
} from './run'
import { isHappeningCandidate, RETRIEVAL_TYPES, type QueryAll, type RetrievalType } from './types'

// Pass-through: a pure stage has no dependency to fail, so its case makes the stage's own
// function throw once; the failure-stages block resets each to the real one after every test.
vi.mock('./name-index', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    entityNameIndexFrom: vi.fn(actual.entityNameIndexFrom as typeof entityNameIndexFrom),
  }
})
vi.mock('./pools', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    buildStructuralFloor: vi.fn(actual.buildStructuralFloor as typeof buildStructuralFloor),
  }
})
vi.mock('./queries', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    buildQueryStack: vi.fn(actual.buildQueryStack as typeof buildQueryStack),
    distributeQueryVectors: vi.fn(actual.distributeQueryVectors as typeof distributeQueryVectors),
  }
})
vi.mock('./injection', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    buildKeywordInjections: vi.fn(actual.buildKeywordInjections as typeof buildKeywordInjections),
  }
})
vi.mock('./ranker', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    rankAll: vi.fn(actual.rankAll as typeof rankAll),
    rankPerType: vi.fn(actual.rankPerType as typeof rankPerType),
  }
})

const DIM = 2

const unitBlob = (x: number, y: number): Uint8Array => {
  const n = Math.hypot(x, y)
  return new Uint8Array(Float32Array.from([x / n, y / n]).buffer)
}

type Row = unknown[]

// vec0 returns id, distance AND the embedding on the match row, so a KNN fixture
// row is three columns wide.
const hit = (id: string, distance = 0, blob = unitBlob(1, 0)): Row => [id, distance, blob]

const entityRow = (
  id: string,
  name: string,
  o: {
    kind?: string
    status?: string
    mode?: string
    description?: string | null
    priority?: number
    keywords?: string[]
    /** Bypasses JSON encoding, for the hand-edited-blob cases. */
    rawKeywords?: string
    stale?: 0 | 1
  } = {},
): Row => [
  id,
  o.kind ?? 'character',
  o.status ?? 'active',
  o.mode ?? 'auto',
  name,
  // Not `??`: these columns are nullable, and a null the caller asked for must
  // reach the row rather than fall back to the default string.
  o.description === undefined ? `About ${name}.` : o.description,
  o.priority ?? 0,
  o.rawKeywords ?? JSON.stringify(o.keywords ?? []),
  o.stale ?? 0,
]

const loreRow = (
  id: string,
  title: string,
  o: {
    body?: string | null
    mode?: string
    priority?: number
    keywords?: string[]
    /** Bypasses JSON encoding, for the hand-edited-blob cases. */
    rawKeywords?: string
    stale?: 0 | 1
  } = {},
): Row => [
  id,
  title,
  o.body === undefined ? `Body of ${title}.` : o.body,
  o.mode ?? 'auto',
  o.priority ?? 0,
  o.rawKeywords ?? JSON.stringify(o.keywords ?? []),
  o.stale ?? 0,
]

const happeningRow = (
  id: string,
  title: string,
  o: { description?: string; common?: 0 | 1; occurredAt?: string | null; stale?: 0 | 1 } = {},
): Row => [
  id,
  title,
  o.description ?? `Description of ${title}.`,
  o.common ?? 0,
  o.occurredAt ?? null,
  o.stale ?? 0,
]

const threadRow = (
  id: string,
  title: string,
  o: {
    status?: string
    mode?: string
    description?: string | null
    resolvedAt?: string | null
    stale?: 0 | 1
  } = {},
): Row => [
  id,
  o.status ?? 'pending',
  o.mode ?? 'auto',
  title,
  o.description === undefined ? `Description of ${title}.` : o.description,
  o.resolvedAt ?? null,
  o.stale ?? 0,
]

const chapterRow = (
  id: string,
  title: string,
  o: {
    summary?: string
    theme?: string
    keywords?: string[]
    stale?: 0 | 1
    sequence?: number
  } = {},
): Row => [
  id,
  title,
  o.summary ?? `Summary of ${title}.`,
  o.theme ?? 'betrayal',
  JSON.stringify(o.keywords ?? []),
  o.stale ?? 0,
  o.sequence ?? 1,
]

const awarenessRow = (
  id: string,
  happeningId: string,
  o: {
    characterId?: string
    learnedAt?: string | null
    pin?: number | null
    source?: string
    retrievalCount?: number
  } = {},
): Row => [
  id,
  happeningId,
  o.characterId ?? 'char_a',
  o.learnedAt ?? null,
  o.pin ?? null,
  o.source ?? 'saw it happen',
  o.retrievalCount ?? 0,
]

type Fixture = {
  entities?: Row[]
  lore?: Row[]
  happenings?: Row[]
  threads?: Row[]
  chapters?: Row[]
  awareness?: Row[]
  chapterRanges?: Row[]
  knn?: Row[]
  /** Answers the by-id vector fetch for pool-admitted rows the KNN never returned. */
  vectorsById?: Row[]
  /** Branch-wide stale-happening total; the pass counts rather than loading them. */
  happeningsStale?: number
  /** Omit for the normal case: every dim family exists. `[]` is a cold start. */
  vecTables?: Row[]
}

/**
 * Answers by SQL shape. These fixtures pin ranking logic, not the column
 * contract — source-rows.test.ts runs the same statements against the real
 * schema. Unhandled SQL throws rather than returning [], so a fixture gap fails
 * loudly.
 */
function makeQueryAll(rows: Fixture): QueryAll & { mock: { calls: unknown[][] } } {
  return vi.fn(async (sql: string, params: unknown[]) => {
    if (sql.includes('sqlite_master')) return rows.vecTables ?? params.map((name) => [name])
    if (sql.includes('MATCH')) return rows.knn ?? []
    // Must precede the source-table arms: `FROM happenings_vec_2` contains the
    // literal `FROM happenings`, so a vector fetch would otherwise be answered
    // with source rows.
    if (sql.includes('_vec_')) return rows.vectorsById ?? []
    // Before the source-table arms: the tripwire counts branch-wide rather than
    // reading the pool subset, so it must not be answered with rows.
    if (sql.includes('COUNT(*)')) return [[rows.happeningsStale ?? 0]]
    if (sql.includes('JOIN story_entries')) return rows.chapterRanges ?? []
    if (sql.includes('happening_awareness')) return rows.awareness ?? []
    if (sql.includes('FROM chapters')) return rows.chapters ?? []
    // By what the statement binds, so an empty chapter-range loop admits nothing: rows are
    // [id, title, description, common, occurredAt, stale].
    if (sql.includes('FROM happenings') && sql.includes(' IN (')) {
      const bound = new Set(params.slice(1))
      const byEntry = sql.includes('occurred_at_entry_id IN')
      return (rows.happenings ?? []).filter((row) => bound.has(byEntry ? row[4] : row[0]))
    }
    if (sql.includes('FROM happenings')) return rows.happenings ?? []
    if (sql.includes('FROM threads')) return rows.threads ?? []
    if (sql.includes('FROM lore')) return rows.lore ?? []
    if (sql.includes('FROM entities')) return rows.entities ?? []
    throw new Error(`fixture has no arm for SQL: ${sql}`)
  })
}

const embedder = () =>
  vi.fn(async (texts: string[]) => ({
    vectors: texts.map(() => Float32Array.from([1, 0])),
    dim: DIM,
  }))

const deps = (over: Partial<RetrievalDeps> = {}): RetrievalDeps => ({
  queryAll: makeQueryAll({}),
  embedTexts: embedder(),
  embedRows: vi.fn(async () => []),
  loadStaleRows: vi.fn(async () => []),
  // Pass-through: revalidation has its own suite in sync.test.ts, and a pass
  // that drops rows here would silently shrink every dirty set under test.
  revalidateRows: vi.fn(async (rows: EmbeddedFieldRow[]) => ({ staleRows: rows, freshOps: [] })),
  runInTransaction: vi.fn(async () => undefined),
  ...over,
})

const BASE: RetrievalParams = {
  branchId: 'br_1',
  modelId: 'm',
  dim: DIM,
  budgets: { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 },
  query: {
    userAction: 'I ask about the amulet.',
    eraName: null,
    piggybackSummary: 'Kara Vex drew the blade.',
  },
  sceneCharacterIds: ['char_a'],
  sceneEntityIds: ['char_a'],
  currentLocationId: null,
  storeEntities: [],
  recentProse: '',
  scanText: 'I ask about the amulet.\nKara Vex drew the blade.',
  keywordRetrieval: { mode: 'boost', budgetShare: 0.5, cascade: false, cascadeMaxDepth: 2 },
}

const params = (
  over: Partial<Omit<RetrievalParams, 'query'>> & {
    query?: Partial<RetrievalParams['query']>
  } = {},
): RetrievalParams => ({ ...BASE, ...over, query: { ...BASE.query, ...over.query } })

function expectOk(out: RetrievalOutcome): RetrievalSuccess {
  if (!out.ok)
    throw new Error(
      `expected a successful pass, got ${out.cancelled ? 'a cancellation' : out.failure.reason}`,
    )
  return out
}

// Narrows past the cancelled arm too: a cancel is `ok: false` and carries no
// failure, so a test reaching for `.failure` has to say it meant a fault.
function expectBlocking(out: RetrievalOutcome): Extract<RetrievalOutcome, { failure: unknown }> {
  if (out.ok) throw new Error('expected a blocking outcome, got a successful pass')
  if (out.cancelled) throw new Error('expected an embedder failure, got a cancellation')
  return out
}

async function faultOf(pass: Promise<RetrievalOutcome>): Promise<RetrievalFaultError> {
  try {
    await pass
  } catch (error) {
    if (error instanceof RetrievalFaultError) return error
    throw error
  }
  throw new Error('expected the pass to reject with a RetrievalFaultError')
}

const tracedIds = (bundle: { traces: readonly { id: string }[] }): string[] =>
  bundle.traces.map((t) => t.id)

type Mocked = { mock: { calls: unknown[][] } }

/** The (sql, params) of every KNN pass the run issued, in call order. */
const knnCalls = (queryAll: Mocked): { sql: string; params: unknown[] }[] =>
  queryAll.mock.calls
    .filter(([sql]) => String(sql).includes('MATCH'))
    .map(([sql, params]) => ({ sql: String(sql), params: params as unknown[] }))

/**
 * Wraps a fixture to record peak in-flight depth. The assertion is on overlap,
 * never on elapsed time, so it cannot flake on a loaded runner. The macrotask
 * hop is load-bearing: without it every stub settles before the next await
 * runs, and nothing overlaps regardless of the code under test.
 */
function instrumented(inner: QueryAll): QueryAll & { peak: { all: number; knn: number } } {
  const peak = { all: 0, knn: 0 }
  let inFlight = 0
  let knnInFlight = 0
  const wrapped = (async (sql: string, params: unknown[]) => {
    const isKnn = sql.includes('MATCH')
    inFlight += 1
    if (isKnn) knnInFlight += 1
    peak.all = Math.max(peak.all, inFlight)
    peak.knn = Math.max(peak.knn, knnInFlight)
    await new Promise((resolve) => setTimeout(resolve, 0))
    try {
      return await inner(sql, params)
    } finally {
      inFlight -= 1
      if (isKnn) knnInFlight -= 1
    }
  }) as QueryAll & { peak: { all: number; knn: number } }
  wrapped.peak = peak
  return wrapped
}

describe('runRetrieval — round-trip concurrency', () => {
  const fixture = () =>
    makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] })

  it('issues the independent source, awareness and range reads together', async () => {
    const queryAll = instrumented(fixture())

    expectOk(await runRetrieval(deps({ queryAll }), params()))

    // Five source-row reads plus awareness, chapter ranges and the vec-table
    // probe. Sequential awaits would hold this at 1.
    expect(queryAll.peak.all).toBeGreaterThanOrEqual(8)
  })

  it('issues the KNN passes together across kinds and query vectors', async () => {
    const queryAll = instrumented(fixture())

    expectOk(await runRetrieval(deps({ queryAll }), params()))

    // Three query vectors across five types; every vector is in hand before the
    // first round trip and the passes share no state.
    expect(queryAll.peak.knn).toBeGreaterThan(1)
  })
})

describe('runRetrieval — sync ordering', () => {
  // Replaces a runtime guard against a branchIds/branchId mismatch: RetrievalDeps
  // no longer carries branchIds, so the sync scope cannot disagree with the
  // branch being retrieved.
  it('syncs exactly the branch it retrieves', async () => {
    const loadStaleRows = vi.fn(async () => [])
    expectOk(await runRetrieval(deps({ loadStaleRows }), params({ branchId: 'br_9' })))

    expect(loadStaleRows).toHaveBeenCalledWith(['br_9'])
  })

  // loadStaleRows must return a dirty row: an empty set short-circuits the sync
  // before it ever reaches embedRows, so this is what actually exercises the
  // sync's own failure path rather than the query embed's.
  const withSyncFailure = async () => {
    const queryAll = makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] })
    const out = await runRetrieval(
      deps({
        queryAll,
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
        ],
        embedRows: async () => {
          throw new EmbedderInitError('embedder down')
        },
      }),
      params(),
    )
    return { ...expectBlocking(out), queryAll }
  }

  it('returns a blocking outcome when the sync stage fails, before any KNN', async () => {
    const { failure, queryAll } = await withSyncFailure()

    expect(failure.reason).toBe('init')
    expect(failure.detail).toBe('embedder down')
    // The sync knew how many rows it was trying to embed, unlike a query-embed failure.
    expect(failure.staleCount).toBe(1)
    expect(knnCalls(queryAll)).toEqual([])
  })

  // The sync stage runs before the floor or the query stack exist, so a failure
  // here has nothing to report beyond the failure itself — unlike a query-embed
  // failure, which reaches both.
  it('carries no partial state when the sync stage fails', async () => {
    const { partial } = await withSyncFailure()

    expect(partial).toEqual({
      stage: 'sync',
      queries: null,
      floor: null,
      bundles: {},
      keywordInjections: [],
      queryRedundancy: [],
    })
  })

  it('reports a cancel during the sync embed at the sync stage', async () => {
    const out = await runRetrieval(
      deps({
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
        ],
        embedRows: async () => {
          throw new EmbedderCancelledError('embed cancelled')
        },
      }),
      params(),
    )

    if (out.ok || !out.cancelled) throw new Error('expected a cancellation')
    expect(out.partial.stage).toBe('sync')
  })

  it('reads the source rows AFTER the sync commits, not before', async () => {
    // embedding_stale is the last column of every source-row projection.
    const clearStale = (row: Row): void => {
      row[row.length - 1] = 0
    }
    const run = async (sync: (row: Row) => void) => {
      const dirty = entityRow('en_dirty', 'Mira', { stale: 1 })
      return expectOk(
        await runRetrieval(
          deps({
            queryAll: makeQueryAll({ entities: [dirty], knn: [hit('en_dirty')] }),
            loadStaleRows: async () => [
              { kind: 'entity', id: 'en_dirty', branchId: 'br_1', fields: ['Mira', null] },
            ],
            runInTransaction: async () => sync(dirty),
          }),
          params({ sceneEntityIds: [], sceneCharacterIds: [] }),
        ),
      )
    }

    // Reading first would snapshot embedding_stale = 1 and fresh() would drop
    // the row from every pool, even though the sync just repaired it.
    expect(tracedIds((await run(clearStale)).bundles.entities)).toEqual(['en_dirty'])
    // Positive control: the same row stays out when the sync does NOT clear it.
    expect(tracedIds((await run(() => undefined)).bundles.entities)).toEqual([])
  })

  it('commits the sync transaction before the first KNN when rows are dirty', async () => {
    const order: string[] = []
    const inner = makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] })
    const out = await runRetrieval(
      deps({
        queryAll: async (sql, p) => {
          if (sql.includes('MATCH')) order.push('knn')
          return inner(sql, p)
        },
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
        ],
        runInTransaction: async () => {
          order.push('sync')
        },
      }),
      params(),
    )

    expectOk(out)
    expect(order[0]).toBe('sync')
    expect(order).toContain('knn')
  })

  it('refreshes stale-row status after a dirty sync commits and before KNN', async () => {
    const order: string[] = []
    const inner = makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] })
    const onRowsSynced = vi.fn(async () => {
      order.push('status')
    })

    const out = await runRetrieval(
      deps({
        queryAll: async (sql, p) => {
          if (sql.includes('MATCH')) order.push('knn')
          return inner(sql, p)
        },
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
        ],
        runInTransaction: async () => {
          order.push('sync')
        },
        onRowsSynced,
      }),
      params(),
    )

    expectOk(out)
    expect(onRowsSynced).toHaveBeenCalledTimes(1)
    expect(order.slice(0, 3)).toEqual(['sync', 'status', 'knn'])
  })

  // Gating the recount on the embed count would leave the pill claiming rows pending
  // that a revalidation-only pass just cleaned, with no later embed to correct it.
  it('refreshes stale-row status after a pass that only revalidates', async () => {
    const onRowsSynced = vi.fn(async () => {})

    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] }),
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
        ],
        revalidateRows: async () => ({ staleRows: [], freshOps: [{ sql: 'CLEAR', params: [] }] }),
        embedRows: async () => {
          throw new Error('a revalidated-fresh pass must not reach the embedder')
        },
        onRowsSynced,
      }),
      params(),
    )

    expectOk(out)
    expect(onRowsSynced).toHaveBeenCalledTimes(1)
  })

  // Clears commit ahead of the embed, so a failed embed still leaves rows this pass
  // cleaned; a dismissed blocked turn would hold an inflated pending total forever.
  const withClearsThenFailedEmbed = (over: Partial<RetrievalDeps> = {}) =>
    runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] }),
        loadStaleRows: async () => [
          { kind: 'lore', id: 'l1', branchId: 'br_1', fields: ['t', 'b'] },
          { kind: 'lore', id: 'l2', branchId: 'br_1', fields: ['t2', 'b2'] },
        ],
        revalidateRows: async (rows) => ({
          staleRows: rows.filter((r) => r.id === 'l2'),
          freshOps: [{ sql: 'CLEAR l1', params: [] }],
        }),
        embedRows: async () => {
          throw new EmbedderInitError('embedder down')
        },
        ...over,
      }),
      params(),
    )

  it('refreshes stale-row status when the embed fails after clears committed', async () => {
    const onRowsSynced = vi.fn(async () => {})

    const out = await withClearsThenFailedEmbed({ onRowsSynced })

    expect(expectBlocking(out).failure.reason).toBe('init')
    expect(onRowsSynced).toHaveBeenCalledTimes(1)
  })

  // The sink is a structural dep, so the type permits a throw the shipped one cannot;
  // losing the embedder diagnosis would leave the reader offering no Switch embedder.
  it('keeps the embedder diagnosis when the status sink throws', async () => {
    const out = await withClearsThenFailedEmbed({
      onRowsSynced: async () => {
        throw new Error('status sink exploded')
      },
    })

    expect(expectBlocking(out).failure.detail).toBe('embedder down')
  })

  it('leaves the status alone when the pass neither embedded nor revalidated', async () => {
    const onRowsSynced = vi.fn(async () => {})

    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] }),
        loadStaleRows: async () => [],
        onRowsSynced,
      }),
      params(),
    )

    expectOk(out)
    expect(onRowsSynced).not.toHaveBeenCalled()
  })
})

describe('runRetrieval — query embed failure', () => {
  // On an ordinary turn nothing is dirty, so runSyncStage returns before it ever
  // reaches the embedder — a dead provider is invisible to it and only the query
  // embed can report it.
  const withQueryEmbed = async (embedTexts: RetrievalDeps['embedTexts']) => {
    const queryAll = makeQueryAll({ entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] })
    const out = await runRetrieval(deps({ queryAll, embedTexts }), params())
    return { ...expectBlocking(out), queryAll }
  }

  it('reports a typed init failure when the embedder session never comes up', async () => {
    const { failure, queryAll } = await withQueryEmbed(async () => {
      throw new EmbedderInitError('no local model')
    })
    expect(failure).toEqual({ reason: 'init', detail: 'no local model', staleCount: null })
    expect(knnCalls(queryAll)).toEqual([])
  })

  // The counterpart to the sync-stage failure above: with nothing dirty, the
  // pass already built the floor and the query stack before it ever reaches
  // the embedder, so a capture of this failure has Q1/Q2/Q3 text to show
  // (probe.md → Failed captures) even though no pool was ever assembled.
  it('carries the floor and query stack when the query embed fails', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_a', 'Kara Vex')] }),
        embedTexts: async () => {
          throw new EmbedderInitError('no local model')
        },
      }),
      params(),
    )

    const { partial } = expectBlocking(out)
    expect(partial.floor?.sceneEntities.map((e) => e.id)).toEqual(['char_a'])
    expect(partial.queries?.specs[0].text).toBe('I ask about the amulet.')
    expect(partial.bundles).toEqual({})
    expect(partial.stage).toBe('query_embed')
  })

  // queryRedundancy must be written alongside partial.queries, not initialised to `[]` up
  // front, or an emitted Q4 leaves a 4-spec stack beside a shorter redundancy array.
  it('keeps queryRedundancy aligned with the query stack when the query embed fails', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_a', 'Kara Vex')] }),
        embedTexts: async () => {
          throw new EmbedderInitError('no local model')
        },
      }),
      params({ query: { emittedQueries: ['marsh nobility'] } }),
    )

    const { partial } = expectBlocking(out)
    // Embed fails AFTER the query stack is built, so partial specs can carry no measurement, but
    // queryRedundancy must stay positionally aligned — noUncheckedIndexedAccess is off, so a
    // short array types as (QueryRedundancy | null)[] yet returns undefined at runtime.
    expect(partial.queryRedundancy).toHaveLength(partial.queries!.specs.length)
    expect(partial.queryRedundancy.every((r) => r === null)).toBe(true)
  })

  // The sync stage already carries a cancel on its own arm; the query embed is the
  // other place the shared abortSignal can land, and 'Switch embedder' is the wrong
  // fix to offer for a user stop.
  it('carries a cancel during the query embed as a cancellation, not a failure', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({ entities: [entityRow('char_a', 'Kara Vex')] }),
        embedTexts: async () => {
          throw new EmbedderCancelledError('embed cancelled')
        },
      }),
      params(),
    )

    expect(out.ok).toBe(false)
    if (out.ok) throw new Error('expected a cancellation')
    expect(out.cancelled).toBe(true)
    // The partial still reports how far the pass got, exactly as the failure arm does.
    expect(out.partial.queries?.specs[0].text).toBe('I ask about the amulet.')
    expect(out.partial.stage).toBe('query_embed')
  })

  it('reports a typed call failure when the embed request itself fails', async () => {
    const { failure } = await withQueryEmbed(async () => {
      throw new EmbedderCallError('502 from provider')
    })
    expect(failure).toEqual({ reason: 'call', detail: '502 from provider', staleCount: null })
  })

  it("takes 'init' for an untyped throw, which has no standing to claim the session is up", async () => {
    const { failure } = await withQueryEmbed(async () => {
      throw new Error('socket hang up')
    })
    expect(failure).toEqual({ reason: 'init', detail: 'socket hang up', staleCount: null })
  })

  it('reports a non-Error throw rather than losing it', async () => {
    const { failure } = await withQueryEmbed(async () => {
      throw 'nope'
    })
    expect(failure).toEqual({ reason: 'init', detail: 'nope', staleCount: null })
  })

  it('fails when the provider serves a dim other than the one the KNN reads', async () => {
    const { failure, queryAll } = await withQueryEmbed(async (texts) => ({
      vectors: texts.map(() => Float32Array.from([1, 0])),
      dim: DIM + 1,
    }))
    expect(failure.reason).toBe('call')
    expect(failure.staleCount).toBeNull()
    // Both dims named: the sqlite-vec error this pre-empts is opaque.
    expect(failure.detail).toContain(String(DIM + 1))
    expect(failure.detail).toContain(`dim-${DIM}`)
    expect(knnCalls(queryAll)).toEqual([])
    // Positive control: the same pass succeeds at the matching dim.
    expect(expectOk(await runRetrieval(deps(), params())).ok).toBe(true)
  })

  // distributeQueryVectors fills the present slots positionally, so a short
  // result would attribute a later query's vector to an earlier slot and every
  // downstream sim would read as truthful. lib/embedder rejects this already;
  // RetrievalDeps.embedTexts is a structural type, so the layer states it too.
  it('fails when the embedder returns fewer vectors than it was given texts', async () => {
    const { failure, queryAll } = await withQueryEmbed(async (texts) => ({
      vectors: texts.slice(1).map(() => Float32Array.from([1, 0])),
      dim: DIM,
    }))
    expect(failure.reason).toBe('call')
    expect(failure.staleCount).toBeNull()
    // Both counts named: this floor leaves Q3 empty, so two slots are embedded.
    expect(failure.detail).toContain('served 1 of the 2')
    expect(knnCalls(queryAll)).toEqual([])
  })

  // The same check two-sided: a surplus batch is no more positionally
  // trustworthy than a short one, and only `!==` rejects both.
  it('fails when the embedder returns more vectors than it was given texts', async () => {
    const { failure, queryAll } = await withQueryEmbed(async (texts) => ({
      vectors: [...texts, 'surplus'].map(() => Float32Array.from([1, 0])),
      dim: DIM,
    }))
    expect(failure.reason).toBe('call')
    expect(failure.staleCount).toBeNull()
    expect(failure.detail).toContain('served 3 of the 2')
    expect(knnCalls(queryAll)).toEqual([])
  })

  // A stored vector that is not unit-norm means this branch's vectors do not
  // match the model the pass reads, which is an embedder problem: escaping as a
  // raw throw would bucket it as an orchestrator error, whose only affordance is
  // a Retry that fails identically instead of Switch embedder.
  it('reports a corrupt stored vector on the embedder surface, not as a throw', async () => {
    const notUnit = new Uint8Array(Float32Array.from([2, 2]).buffer)
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('char_b', 'Mira')],
          knn: [hit('char_b', 0, notUnit)],
        }),
      }),
      params(),
    )

    const { failure, partial } = expectBlocking(out)
    expect(failure.reason).toBe('init')
    expect(failure.detail).toMatch(/unit-norm/)
    // This throw comes from deep inside pool assembly — after the floor and the
    // query stack exist, but before any bundle is ranked — and it unwinds past
    // runRetrievalPass entirely, so only the accumulator runRetrieval owns can
    // still report what the pass had reached.
    expect(partial.floor).not.toBeNull()
    expect(partial.queries).not.toBeNull()
    expect(partial.bundles).toEqual({})
    expect(partial.stage).toBe('knn')
  })

  // Chapters ranks before the happenings pool builds, so a corrupt vector that
  // fails happenings specifically is the only failure that can observe a
  // non-empty partial.bundles.
  it('keeps only the chapters bundle when a corrupt vector fails the happenings pool', async () => {
    const notUnit = new Uint8Array(Float32Array.from([2, 2]).buffer)
    const inner = makeQueryAll({
      chapters: [chapterRow('ch_1', 'The Tin Gate')],
      happenings: [happeningRow('hap_1', 'The bell rang', { common: 1 })],
    })
    const queryAll = vi.fn(async (sql: string, p: unknown[]) => {
      if (sql.includes('MATCH')) {
        if (sql.includes('chapter_summaries_vec')) return [hit('ch_1', 0, unitBlob(1, 0))]
        if (sql.includes('happenings_vec')) return [hit('hap_1', 0, notUnit)]
        return []
      }
      return inner(sql, p)
    })

    const out = await runRetrieval(deps({ queryAll }), params())

    const { partial } = expectBlocking(out)
    expect(Object.keys(partial.bundles)).toEqual(['chapters'])
    expect(partial.bundles.chapters?.selected.map((c) => c.id)).toEqual(['ch_1'])
    expect(partial.stage).toBe('happenings_pool')
  })

  // Companion to the sync stage's hand-off test. The query embed is the second
  // place a stalled provider can park the turn, and the bounded signal the phase
  // builds is worthless if the pass drops it on the floor.
  it('hands the abort signal to the query embed', async () => {
    const abortSignal = new AbortController().signal
    const embedTexts = embedder()

    expect(expectOk(await runRetrieval(deps({ abortSignal, embedTexts }), params())).ok).toBe(true)
    expect(embedTexts).toHaveBeenCalledWith(expect.anything(), abortSignal)
  })

  // The counterpart to the test above. A locked DB, a dead IPC bridge or a bug
  // in the ranker says nothing about the stored vectors, so it must NOT take the
  // embedder surface — whose fix action re-indexes the whole story.
  it('lets a SQL fault escape instead of reporting it on the embedder surface', async () => {
    const locked = new Error('SQLITE_BUSY: database is locked')

    const error = await faultOf(
      runRetrieval(
        deps({
          queryAll: vi.fn(async () => {
            throw locked
          }),
        }),
        params(),
      ),
    )

    expect(error.cause).toBe(locked)
    // The first statement the pass issues is a source read; the sync's reads are deps.
    expect(error.stage).toBe('source_load')
  })
})

describe('runRetrieval — failure stages', () => {
  afterEach(() => {
    vi.mocked(entityNameIndexFrom).mockReset()
    vi.mocked(buildStructuralFloor).mockReset()
    vi.mocked(buildQueryStack).mockReset()
    vi.mocked(distributeQueryVectors).mockReset()
    vi.mocked(buildKeywordInjections).mockReset()
    vi.mocked(rankPerType).mockReset()
    vi.mocked(rankAll).mockReset()
  })

  // Reaches every stage: char_a stands in the scene, char_b pools, and ch_1 seats in chapters
  // before the happenings pool builds.
  const everyStage = () =>
    makeQueryAll({
      entities: [entityRow('char_a', 'Kara Vex'), entityRow('char_b', 'Mira')],
      chapters: [chapterRow('ch_1', 'The Tin Gate')],
      knn: [hit('char_b'), hit('ch_1')],
    })

  const failingOn = (matches: (sql: string) => boolean, fault: unknown): QueryAll => {
    const inner = everyStage()
    return vi.fn(async (sql: string, bound: unknown[]) => {
      if (matches(sql)) throw fault
      return inner(sql, bound)
    })
  }

  type StageCase = {
    stage: RetrievalStage
    via: string
    arm: (fault: unknown, input: RetrievalParams) => Partial<RetrievalDeps>
    floor: boolean
    queries: boolean
    bundles: RetrievalType[]
  }

  const CASES: StageCase[] = [
    {
      stage: 'sync',
      via: 'the dirty-set read rejecting',
      arm: (fault) => ({
        loadStaleRows: async () => {
          throw fault
        },
      }),
      floor: false,
      queries: false,
      bundles: [],
    },
    {
      stage: 'source_load',
      via: 'the vec-table probe rejecting',
      arm: (fault) => ({ queryAll: failingOn((sql) => sql.includes('sqlite_master'), fault) }),
      floor: false,
      queries: false,
      bundles: [],
    },
    {
      stage: 'floor_queries',
      via: 'the name index throwing',
      arm: (fault) => {
        vi.mocked(entityNameIndexFrom).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: false,
      queries: false,
      bundles: [],
    },
    {
      stage: 'floor_queries',
      via: 'the floor build throwing',
      arm: (fault) => {
        vi.mocked(buildStructuralFloor).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: false,
      queries: false,
      bundles: [],
    },
    {
      stage: 'floor_queries',
      via: 'the query stack throwing once the floor is built',
      arm: (fault) => {
        vi.mocked(buildQueryStack).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: true,
      queries: false,
      bundles: [],
    },
    {
      stage: 'query_embed',
      via: 'reading the query embed result throwing',
      // embedTexts' own throws are classified; reading what it resolved is not guarded.
      arm: (fault) => ({
        embedTexts: async () => ({
          get vectors(): Float32Array[] {
            throw fault
          },
          dim: DIM,
        }),
      }),
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'query_embed',
      via: 'the query vectors failing to distribute',
      arm: (fault) => {
        vi.mocked(distributeQueryVectors).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'query_embed',
      via: 'the pool inputs failing to assemble',
      // Nothing reads scanText before the pool inputs do.
      arm: (fault, input) => {
        Object.defineProperty(input, 'scanText', {
          get: () => {
            throw fault
          },
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'knn',
      via: 'an entity KNN rejecting',
      arm: (fault) => ({
        queryAll: failingOn((sql) => sql.includes('MATCH') && sql.includes('entities_vec'), fault),
      }),
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'knn',
      via: 'the redundancy measure throwing',
      arm: (fault) => {
        vi.mocked(buildQueryStack).mockImplementationOnce((input) => {
          // The once-implementation is spent by now, so this runs the real one.
          const stack = buildQueryStack(input)
          const map = (): never => {
            throw fault
          }
          return { ...stack, slots: Object.assign([...stack.slots], { map }) }
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'rank_chapters',
      via: 'the keyword pre-pass throwing',
      arm: (fault) => {
        vi.mocked(buildKeywordInjections).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'rank_chapters',
      via: 'the chapter ranking throwing',
      arm: (fault) => {
        vi.mocked(rankPerType).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [],
    },
    {
      stage: 'happenings_pool',
      via: 'the boosted-entry set failing on the seated chapters',
      arm: (fault) => {
        vi.mocked(rankPerType).mockImplementationOnce((...args) => {
          const ranked = rankPerType(...args)
          const iterate = (): never => {
            throw fault
          }
          return {
            ...ranked,
            selected: Object.assign([...ranked.selected], { [Symbol.iterator]: iterate }),
          }
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: ['chapters'],
    },
    {
      stage: 'happenings_pool',
      via: 'the happenings KNN rejecting',
      arm: (fault) => ({
        queryAll: failingOn(
          (sql) => sql.includes('MATCH') && sql.includes('happenings_vec'),
          fault,
        ),
      }),
      floor: true,
      queries: true,
      bundles: ['chapters'],
    },
    {
      stage: 'rank_all',
      via: 'the final ranking throwing',
      arm: (fault) => {
        vi.mocked(rankAll).mockImplementationOnce(() => {
          throw fault
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: ['chapters'],
    },
    {
      stage: 'rank_all',
      via: 'the awareness targets failing to read',
      arm: (fault) => {
        vi.mocked(rankAll).mockImplementationOnce((...args) => {
          const ranked = rankAll(...args)
          const filter = (): never => {
            throw fault
          }
          const selected = Object.assign([...ranked.happenings.selected], { filter })
          return { ...ranked, happenings: { ...ranked.happenings, selected } }
        })
        return {}
      },
      floor: true,
      queries: true,
      bundles: [...RETRIEVAL_TYPES],
    },
  ]

  // Captures persist these names, and probe.md → Failed captures fixes their order.
  it('names the stages in execution order', () => {
    expect(RETRIEVAL_STAGES).toEqual([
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

  it('reaches the end of the pass on the same fixture when nothing throws', async () => {
    const out = expectOk(await runRetrieval(deps({ queryAll: everyStage() }), params()))

    expect(out.bundles.chapters.selected.map((c) => c.id)).toEqual(['ch_1'])
  })

  it.each(CASES)('wraps $via at stage $stage', async ({ stage, arm, floor, queries, bundles }) => {
    const fault = new Error(`${stage} fault`)

    const input = params()

    const error = await faultOf(
      runRetrieval(deps({ queryAll: everyStage(), ...arm(fault, input) }), input),
    )

    expect(error.stage).toBe(stage)
    // The same reference: the phase rethrows it, and the orchestrator classifies what it gets.
    expect(error.cause).toBe(fault)
    expect(error.partial.floor !== null).toBe(floor)
    expect(error.partial.queries !== null).toBe(queries)
    expect(new Set(Object.keys(error.partial.bundles))).toEqual(new Set(bundles))
  })

  it.each<[string, () => void]>([
    [
      'the chapter ranking',
      () => {
        vi.mocked(rankPerType).mockImplementationOnce(() => {
          throw new Error('ranker gave up')
        })
      },
    ],
    [
      'the final ranking',
      () => {
        vi.mocked(rankAll).mockImplementationOnce(() => {
          throw new Error('ranker gave up')
        })
      },
    ],
  ])('keeps the keyword matches and the Q4 redundancy when %s throws', async (_what, arm) => {
    arm()
    const queryAll = makeQueryAll({
      entities: [entityRow('char_a', 'Kara Vex'), entityRow('char_b', 'Mira')],
      lore: [loreRow('lore_far', 'The Aetherium', { keywords: ['aetherium'] })],
      knn: [hit('char_a'), hit('char_b')],
    })

    const { partial } = await faultOf(
      runRetrieval(
        deps({ queryAll }),
        params({
          keywordRetrieval: {
            mode: 'inject',
            budgetShare: 0.5,
            cascade: false,
            cascadeMaxDepth: 2,
          },
          scanText: 'The aetherium hums below.',
          query: { emittedQueries: ['House Eldrin'] },
        }),
      ),
    )

    expect(partial.keywordInjections.map((i) => i.row.id)).toEqual(['lore_far'])
    // The stub answers all three floor-seatable kinds alike, and only char_a is seated.
    expect(partial.queryRedundancy).toEqual([null, null, null, { ratio: 0.5, k: 6 }])
  })

  it('wraps a thrown non-Error as it was thrown', async () => {
    vi.mocked(rankAll).mockImplementationOnce(() => {
      throw 'ranker gave up'
    })

    const error = await faultOf(runRetrieval(deps({ queryAll: everyStage() }), params()))

    expect(error.cause).toBe('ranker gave up')
    expect(error.stage).toBe('rank_all')
    expect(error.name).toBe('RetrievalFaultError')
    expect(error.message).toBe('retrieval failed at rank_all: ranker gave up')
  })
})

describe('runRetrieval — KNN passes', () => {
  /** The vec family each pass targeted, which encodes both the kind and the dim. */
  const knnTables = (queryAll: Mocked): (string | undefined)[] =>
    knnCalls(queryAll).map((c) => /FROM\s+(\S+)/.exec(c.sql)?.[1])

  // Counted per family rather than compared as an ordered list: the kinds now
  // issue concurrently, and happenings deliberately trail the chapter ranking,
  // so call order is an implementation detail. The one ordering that IS a
  // contract has its own test below.
  const knnCountsByFamily = (queryAll: Mocked): Record<string, number> => {
    const out: Record<string, number> = {}
    for (const table of knnTables(queryAll))
      if (table !== undefined) out[table] = (out[table] ?? 0) + 1
    return out
  }

  const perKind = (times: number): Record<string, number> =>
    Object.fromEntries(
      ['entities_vec', 'lore_vec', 'happenings_vec', 'threads_vec', 'chapter_summaries_vec'].map(
        (family) => [`${family}_${DIM}`, times],
      ),
    )

  // Every query is present here: Q1 from userAction, Q2 from the seated scene
  // entity, Q3 from the piggyback summary.
  const allThree = () => makeQueryAll({ entities: [entityRow('char_a', 'Kara Vex')] })

  it("issues one pass per present query per type, against that type's vec family", async () => {
    const queryAll = allThree()
    const out = expectOk(await runRetrieval(deps({ queryAll }), params()))

    expect(out.queries.presence).toEqual([true, true, true])
    expect(knnCountsByFamily(queryAll)).toEqual(perKind(3))
  })

  it('issues an extra pass per emitted Q4 query and blends it as one pooled share', async () => {
    const queryAll = makeQueryAll({
      entities: [entityRow('char_a', 'Kara Vex'), entityRow('char_b', 'Mira')],
      knn: [hit('char_b')],
    })
    // Orthogonal past the fixed three: a blend that ignored the Q4 sims would
    // score the same as one that charged them.
    const embedTexts = vi.fn(async (texts: string[]) => ({
      vectors: texts.map((_, i) => Float32Array.from(i < 3 ? [1, 0] : [0, 1])),
      dim: DIM,
    }))
    const out = expectOk(
      await runRetrieval(
        deps({ queryAll, embedTexts }),
        params({ query: { emittedQueries: ['House Eldrin', 'marsh nobility'] } }),
      ),
    )

    expect(out.queries.slots).toEqual(['action', 'digest', 'summary', 'direct', 'direct'])
    expect(knnCountsByFamily(queryAll)).toEqual(perKind(5))
    const trace = out.bundles.entities.traces[0]
    expect(trace.sims).toEqual([1, 1, 1, 0, 0])
    // (0.3 + 0.25 + 0.2 + 0.25 * mean(0, 0)) / 1.0
    expect(trace.simBlend).toBeCloseTo(0.75, 10)
  })

  // A story that needs no lead entity embeds nothing at creation, so the dim
  // family does not exist on turn 1 and vec0 answers a KNN with "no such table".
  it('skips the KNN entirely when the dim family does not exist yet', async () => {
    const queryAll = makeQueryAll({ entities: [entityRow('char_a', 'Kara Vex')], vecTables: [] })
    const out = expectOk(await runRetrieval(deps({ queryAll }), params()))

    expect(knnTables(queryAll)).toEqual([])
    expect(out.bundles.entities.selected).toEqual([])
  })

  it('collapses to one pass per type when only Q1 has text', async () => {
    const queryAll = allThree()
    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({
          sceneEntityIds: [],
          sceneCharacterIds: [],
          query: { piggybackSummary: null },
        }),
      ),
    )

    expect(out.queries.presence).toEqual([true, false, false])
    expect(knnCountsByFamily(queryAll)).toEqual(perKind(1))
  })

  it('binds the configured k, branch and model on every pass', async () => {
    const queryAll = allThree()
    expectOk(await runRetrieval(deps({ queryAll }), params({ modelId: 'bge-m3' })))

    const calls = knnCalls(queryAll)
    expect(calls).toHaveLength(15)
    for (const { sql, params: bound } of calls) {
      expect(sql).toContain('k = ?')
      // knnQuery binds [vector, k, branchId, modelId].
      expect(bound[0]).toBeInstanceOf(Uint8Array)
      expect(bound[1]).toBe(KNN_K)
      expect(bound[2]).toBe('br_1')
      expect(bound[3]).toBe('bge-m3')
    }
  })
})

/**
 * retrieval.md → Chapter-match boost on happenings. The boost exists because
 * pure-similarity happening retrieval comes out scattered, so gating pool
 * membership on that same similarity puts the boost out of reach of exactly the
 * rows it is meant to rescue: a happening outside the KNN cut for all three
 * query vectors is never scored at all.
 */
describe('runRetrieval — chapter-range pool admission', () => {
  const inRange = () =>
    makeQueryAll({
      // The KNN never returns hap_far; only its chapter range does.
      knn: [hit('ch1')],
      chapters: [chapterRow('ch1', 'The Tin Gate')],
      chapterRanges: [['ch1', 1, 'entry_7']],
      happenings: [happeningRow('hap_far', 'Kara traded the amulet', { occurredAt: 'entry_7' })],
      awareness: [awarenessRow('aw_1', 'hap_far')],
      vectorsById: [['hap_far', unitBlob(1, 0)]],
    })

  it('admits a happening inside a seated chapter range that no KNN pass returned', async () => {
    const queryAll = inRange()

    const out = expectOk(await runRetrieval(deps({ queryAll }), params()))

    expect(tracedIds(out.bundles.happenings)).toContain('hap_far')
    const trace = out.bundles.happenings.traces.find((t) => t.id === 'hap_far')
    expect(trace?.chapterBoostApplied).toBe(true)
  })

  it('ranks chapters before the happenings KNN, since seating decides admission', async () => {
    const queryAll = inRange()

    expectOk(await runRetrieval(deps({ queryAll }), params()))

    const families = knnCalls(queryAll).map((c) => /FROM\s+(\S+)/.exec(c.sql)?.[1])
    const lastChapter = families.lastIndexOf(`chapter_summaries_vec_${DIM}`)
    const firstHappening = families.indexOf(`happenings_vec_${DIM}`)
    expect(lastChapter).toBeGreaterThanOrEqual(0)
    expect(firstHappening).toBeGreaterThan(lastChapter)
  })

  // Admission widens the pool; it does not bypass the pool's own predicates.
  it('still applies the POV-awareness filter to an admitted happening', async () => {
    const queryAll = makeQueryAll({
      knn: [hit('ch1')],
      chapters: [chapterRow('ch1', 'The Tin Gate')],
      chapterRanges: [['ch1', 1, 'entry_7']],
      happenings: [happeningRow('hap_far', 'Unwitnessed', { occurredAt: 'entry_7' })],
      // No awareness row and not common knowledge: outside the scene POV union.
      awareness: [],
      vectorsById: [['hap_far', unitBlob(1, 0)]],
    })

    const out = expectOk(await runRetrieval(deps({ queryAll }), params()))

    expect(tracedIds(out.bundles.happenings)).not.toContain('hap_far')
  })

  // A row with no vector in this family was never embedded under this model;
  // defaulting it to zeros would score it as a real candidate.
  it('drops an admitted id whose vector the family does not hold', async () => {
    const queryAll = makeQueryAll({
      knn: [hit('ch1')],
      chapters: [chapterRow('ch1', 'The Tin Gate')],
      chapterRanges: [['ch1', 1, 'entry_7']],
      happenings: [happeningRow('hap_far', 'Never embedded', { occurredAt: 'entry_7' })],
      awareness: [awarenessRow('aw_1', 'hap_far')],
      vectorsById: [],
    })

    const out = expectOk(await runRetrieval(deps({ queryAll }), params()))

    expect(tracedIds(out.bundles.happenings)).not.toContain('hap_far')
  })

  it('fetches vectors only for admitted ids the KNN did not already return', async () => {
    const queryAll = makeQueryAll({
      knn: [hit('ch1')],
      chapters: [chapterRow('ch1', 'The Tin Gate')],
      chapterRanges: [['ch1', 1, 'entry_7']],
      happenings: [happeningRow('hap_far', 'Kara traded', { occurredAt: 'entry_7' })],
      awareness: [awarenessRow('aw_1', 'hap_far')],
      vectorsById: [['hap_far', unitBlob(1, 0)]],
    })

    expectOk(await runRetrieval(deps({ queryAll }), params()))

    const fetches = queryAll.mock.calls.filter(
      ([sql]) => String(sql).includes('_vec_') && !String(sql).includes('MATCH'),
    )
    expect(fetches).toHaveLength(1)
    // knnQuery already carried every hit's embedding on its match row.
    expect(fetches[0][1]).toEqual(['br_1', 'm', 'hap_far'])
  })
})

// retrieval.md → Scoring function, chapters_old: three closed chapters, so an entry in chapter n
// reads 4 − n; e_open sits in the open region (chapter 4).
describe('runRetrieval — chapter age', () => {
  const CLOSED: Row[] = [
    ['ch_1', 1, 'e_ch1'],
    ['ch_2', 2, 'e_ch2'],
    ['ch_3', 3, 'e_ch3'],
  ]
  const lastSeenIn = (entryId: string) =>
    ({ lastSeenAt: { entryId, locationId: null, worldTime: 0 } }) as never

  const pass = (
    chapterRanges: Row[],
    over: Partial<Fixture> = {},
    extraStore: RetrievalParams['storeEntities'] = [],
  ) =>
    runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('char_gone', 'Mira'),
            entityRow('char_near', 'Dalen'),
            entityRow('loc_1', 'The Hollow', { kind: 'location' }),
          ],
          lore: [loreRow('lore_1', 'Veilstone')],
          happenings: [
            happeningRow('hap_1', 'The oath', { occurredAt: 'e_ch1' }),
            happeningRow('hap_2', 'The flood', { occurredAt: 'e_ch2' }),
            happeningRow('hap_common', 'The bell', { common: 1, occurredAt: 'e_ch1' }),
          ],
          awareness: [
            awarenessRow('haw_1', 'hap_1', { learnedAt: 'e_ch1', pin: 0.5 }),
            // No anchor of its own, so it ages from the happening's.
            awarenessRow('haw_2', 'hap_2', { learnedAt: null }),
            awarenessRow('haw_common', 'hap_common', { learnedAt: 'e_ch1', pin: 0.9 }),
          ],
          threads: [
            threadRow('th_resolved', 'The debt', { status: 'resolved', resolvedAt: 'e_ch1' }),
            threadRow('th_pending', 'The amulet'),
            // Reopened by a pass, which keeps the resolved ref beside the new status.
            threadRow('th_reopened', 'The toll', { status: 'pending', resolvedAt: 'e_ch1' }),
          ],
          chapters: [chapterRow('ch_1', 'Chapter One')],
          chapterRanges,
          knn: [
            hit('char_gone'),
            hit('char_near'),
            hit('loc_1'),
            hit('lore_1'),
            hit('hap_1'),
            hit('hap_2'),
            hit('hap_common'),
            hit('th_resolved'),
            hit('th_pending'),
            hit('th_reopened'),
            hit('ch_1'),
          ],
          ...over,
        }),
      }),
      params({
        sceneEntityIds: [],
        storeEntities: [
          makeEntity({
            id: 'char_gone',
            kind: 'character',
            name: 'Mira',
            state: lastSeenIn('e_ch3'),
          }),
          makeEntity({
            id: 'char_near',
            kind: 'character',
            name: 'Dalen',
            state: lastSeenIn('e_open'),
          }),
          makeEntity({ id: 'loc_1', kind: 'location', name: 'The Hollow' }),
          ...extraStore,
        ],
      }),
    )

  const agesOf = (out: RetrievalOutcome) => {
    const { bundles } = expectOk(out)
    return Object.fromEntries(
      RETRIEVAL_TYPES.flatMap((type) => bundles[type].traces.map((t) => [t.id, t.chaptersOld])),
    )
  }

  it('reads every candidate as current on a story with no closed chapter', async () => {
    expect(agesOf(await pass([], { chapters: [] }))).toEqual({
      char_gone: 0,
      char_near: 0,
      loc_1: 0,
      lore_1: 0,
      hap_1: 0,
      hap_2: 0,
      hap_common: 0,
      th_resolved: 0,
      th_pending: 0,
      th_reopened: 0,
    })
  })

  it('ages a happening, an off-stage character and a resolved thread once chapters close', async () => {
    expect(agesOf(await pass(CLOSED))).toEqual({
      // Last seen in the newest closed chapter, and in the open region.
      char_gone: 1,
      char_near: 0,
      loc_1: 0,
      lore_1: 0,
      hap_1: 3,
      hap_2: 2,
      hap_common: 0,
      th_resolved: 3,
      th_pending: 0,
      th_reopened: 0,
      ch_1: 0,
    })
  })

  // The character beside them is the control: the same stored state ages it.
  it('reads a place, an item and a faction as 0 whatever lastSeenAt their state holds', async () => {
    const seenInChapterOne = [
      ['char_old', 'Oren', 'character'],
      ['loc_lit', 'The Lantern', 'location'],
      ['item_lamp', 'The Lamp', 'item'],
      ['fac_guild', 'The Guild', 'faction'],
    ] as const
    const out = await pass(
      CLOSED,
      {
        entities: seenInChapterOne.map(([id, name, kind]) => entityRow(id, name, { kind })),
        knn: seenInChapterOne.map(([id]) => hit(id)),
      },
      seenInChapterOne.map(([id, name, kind]) =>
        makeEntity({ id, kind, name, state: lastSeenIn('e_ch1') }),
      ),
    )

    const ages = expectOk(out).bundles.entities.traces.map((t) => [t.id, t.chaptersOld])
    expect(Object.fromEntries(ages)).toEqual({
      char_old: 3,
      loc_lit: 0,
      item_lamp: 0,
      fac_guild: 0,
    })
  })

  it('reads a common-knowledge happening as unpinned and undecayed whatever its rows say', async () => {
    const trace = expectOk(await pass(CLOSED)).bundles.happenings.traces.find(
      (t) => t.id === 'hap_common',
    )

    expect(trace).toMatchObject({ chaptersOld: 0, pinSignal: 0, recencyFactor: 1 })
  })

  // Aria: 3 × (1 − 0.9) = 0.3. Jorin: 1 × (1 − 0) = 1. The youngest age beside the largest pin,
  // from different rows, would read { 1, 0.9 }, a decay of 0.1 neither row earns.
  it("takes the deciding holder's age and pin together", async () => {
    const out = await pass(CLOSED, {
      happenings: [happeningRow('hap_1', 'The oath', { occurredAt: 'e_ch1' })],
      awareness: [
        awarenessRow('haw_aria', 'hap_1', { characterId: 'char_a', learnedAt: 'e_ch1', pin: 0.9 }),
        awarenessRow('haw_jorin', 'hap_1', { characterId: 'char_b', learnedAt: 'e_ch3', pin: 0 }),
      ],
    })

    const trace = expectOk(out).bundles.happenings.traces.find((t) => t.id === 'hap_1')
    expect(trace).toMatchObject({ chaptersOld: 3, pinSignal: 0.9 })
    expect(trace?.recencyFactor).toBeCloseTo(Math.exp(-0.07 * 3 * 0.1), 6)
  })
})

describe('runRetrieval — query stack', () => {
  it('renders Q2 from the structural floor', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('char_a', 'Kara Vex'),
            entityRow('loc_1', 'The Hollow', { kind: 'location' }),
          ],
          threads: [threadRow('th_1', 'The Amulet', { status: 'active' })],
        }),
      }),
      params({ currentLocationId: 'loc_1' }),
    )

    expect(expectOk(out).queries.specs[1].text).toBe(
      'Kara Vex, The Hollow.\nActive threads: The Amulet.',
    )
  })

  // The disabling reaches the shrine through its region; the region the scene stands inside
  // keeps its own row out but not the market beside the scene.
  it('keeps the places disabled around the scene off the floor and out of the pool', async () => {
    const tree: [id: string, parent: string | null, mode: 'auto' | 'always' | 'disabled'][] = [
      ['loc_eldra', null, 'auto'],
      ['loc_vellis', 'loc_eldra', 'disabled'],
      ['loc_anchor', 'loc_vellis', 'auto'],
      ['loc_market', 'loc_vellis', 'auto'],
      ['loc_thorn', null, 'disabled'],
      ['loc_shrine', 'loc_thorn', 'always'],
    ]
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            ...tree.map(([id, , mode]) => entityRow(id, id, { kind: 'location', mode })),
            entityRow('char_b', 'Mira'),
          ],
          knn: [...tree.map(([id]) => hit(id)), hit('char_b')],
        }),
      }),
      params({
        currentLocationId: 'loc_anchor',
        storeEntities: tree.map(([id, parent, injectionMode]) =>
          makeEntity({
            id,
            kind: 'location',
            name: id,
            injectionMode,
            state: { parent_location_id: parent },
          }),
        ),
      }),
    )

    const ok = expectOk(out)
    expect(ok.floor.alwaysEntities).toEqual([])
    expect(ok.bundles.entities.selected.map((r) => r.id).sort()).toEqual([
      'char_b',
      'loc_eldra',
      'loc_market',
    ])
  })

  it('skips the embed call when every query is empty', async () => {
    const embedTexts = embedder()
    const out = await runRetrieval(
      deps({
        embedTexts,
        queryAll: makeQueryAll({
          lore: [loreRow('lore_1', 'Veilstone', { mode: 'always' })],
          knn: [hit('lore_1')],
        }),
      }),
      params({
        sceneEntityIds: [],
        sceneCharacterIds: [],
        query: { userAction: '', piggybackSummary: null },
      }),
    )

    const ok = expectOk(out)
    expect(embedTexts).not.toHaveBeenCalled()
    // The floor never consults a vector, so it survives a fully absent query stack.
    expect(ok.floor.alwaysLore.map((l) => l.id)).toEqual(['lore_1'])
    expect(Object.values(ok.bundles).every((b) => b.selected.length === 0)).toBe(true)
  })
})

// retrieval.md → Redundancy. `char_a` (seated by the floor) and `lo_x` (unseated) fixture the
// PRE-filter top-K: filterEntityPool removes floor rows afterward, so a post-filter ratio reads 0.
describe('runRetrieval — per-Q4 redundancy', () => {
  const SEATED = entityRow('char_a', 'Kara Vex')
  const UNSEATED = loreRow('lo_x', 'Marsh law')
  const ASK = { query: { emittedQueries: ['marsh nobility'] } }

  const passWith = async (fixture: Parameters<typeof makeQueryAll>[0]) =>
    expectOk(await runRetrieval(deps({ queryAll: makeQueryAll(fixture) }), params(ASK)))

  /**
   * makeQueryAll answers every kind's MATCH from one list, but each id lives in only one kind's
   * vec table; passByKind routes fixtures per table so they don't triple-count in the merge.
   */
  const passByKind = async (
    fixture: Parameters<typeof makeQueryAll>[0],
    knn: { entity?: Row[]; lore?: Row[]; thread?: Row[]; chapter?: Row[] },
    over: Parameters<typeof params>[0] = {},
  ) => {
    const base = makeQueryAll(fixture)
    const queryAll = vi.fn(async (sql: string, p: unknown[]) => {
      if (!sql.includes('MATCH')) return base(sql, p)
      if (sql.includes('entities_vec_')) return knn.entity ?? []
      if (sql.includes('lore_vec_')) return knn.lore ?? []
      if (sql.includes('threads_vec_')) return knn.thread ?? []
      if (sql.includes('chapter_summaries_vec_')) return knn.chapter ?? []
      return []
    })
    return expectOk(await runRetrieval(deps({ queryAll }), params({ ...ASK, ...over })))
  }

  it('reports null on the three fixed slots', async () => {
    const out = await passWith({ entities: [SEATED], knn: [hit('char_a')] })
    expect(out.queryRedundancy.slice(0, 3)).toEqual([null, null, null])
  })

  it('scores 1.0 when the floor had already seated the whole top-K', async () => {
    const out = await passByKind({ entities: [SEATED] }, { entity: [hit('char_a')] })
    expect(out.queryRedundancy[3]).toEqual({ ratio: 1, k: 1 })
  })

  it('scores 0 when the floor seated none of the top-K', async () => {
    const out = await passByKind({ entities: [SEATED], lore: [UNSEATED] }, { lore: [hit('lo_x')] })
    expect(out.queryRedundancy[3]).toEqual({ ratio: 0, k: 1 })
  })

  // Chapters/happenings can never be in floor.seatedIds (pools.ts seats entity/lore/thread
  // only), so counting their top-K would deflate every ratio; chapters return an id no other
  // kind does, which moves k from 2 to 3 the moment they're counted.
  it('measures over the entity, lore and thread top-Ks only', async () => {
    const out = await passByKind(
      { entities: [SEATED], lore: [UNSEATED] },
      { entity: [hit('char_a')], lore: [hit('lo_x')], chapter: [hit('ch_only')] },
    )
    expect(out.queryRedundancy[3]).toEqual({ ratio: 0.5, k: 2 })
  })

  // REDUNDANCY_K cuts the 10 nearest GLOBALLY across seatable kinds — not a per-kind cut, not
  // the full KNN pass. Fixture forces both wrong approaches to read { ratio: 10/12, k: 12 }
  // while the correct global cut reads { ratio: 0.8, k: 10 }, so the assertion distinguishes them.
  it('measures the REDUNDANCY_K nearest rows across kinds, not one cut per kind', async () => {
    const sceneIds = Array.from({ length: 10 }, (_, i) => `char_s${i}`)
    const out = await passByKind(
      {
        entities: sceneIds.map((id, i) => entityRow(id, `Scene ${i}`)),
        lore: [loreRow('lo_far', 'Marsh law'), loreRow('lo_near', 'Tide law')],
      },
      {
        entity: sceneIds.map((id, i) => hit(id, 0.5 + i * 0.1)),
        lore: [hit('lo_near', 0.1), hit('lo_far', 0.2)],
      },
      { sceneEntityIds: sceneIds, sceneCharacterIds: sceneIds },
    )

    expect(out.floor.seatedIds.size).toBe(10)
    expect(out.queryRedundancy[3]).toEqual({ ratio: 0.8, k: 10 })
  })

  // Cold start: no dim family exists, so runKnn returns null and there's no top-K to measure.
  // 0/0 is not 0 — an unmeasurable query must not read as a perfectly novel one.
  it('reports null for a Q4 whose top-K came back empty', async () => {
    const out = await passWith({ entities: [SEATED], vecTables: [] })
    expect(out.queryRedundancy[3]).toBeNull()
  })
})

describe('runRetrieval — pools', () => {
  it('excludes a floor-seated entity from the entity pool', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('char_a', 'Kara Vex'), entityRow('char_b', 'Mira')],
          knn: [hit('char_a'), hit('char_b')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(ok.floor.sceneEntities.map((e) => e.id)).toContain('char_a')
    expect(tracedIds(ok.bundles.entities)).not.toContain('char_a')
    expect(tracedIds(ok.bundles.entities)).toContain('char_b')
  })

  it('drops a KNN hit the pool predicates exclude', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          lore: [
            loreRow('lore_off', 'Silenced', { mode: 'disabled' }),
            loreRow('lore_on', 'Veilstone', { priority: 60 }),
          ],
          knn: [hit('lore_off'), hit('lore_on')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(tracedIds(ok.bundles.lore)).not.toContain('lore_off')
    expect(tracedIds(ok.bundles.lore)).toContain('lore_on')
    expect(ok.bundles.lore.traces[0].pinSignal).toBe(0.6)
  })

  it('limits the pool to the ids the KNN union returned', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          lore: [loreRow('lore_near', 'Veilstone'), loreRow('lore_far', 'Driftmark')],
          knn: [hit('lore_near')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(tracedIds(ok.bundles.lore)).toEqual(['lore_near'])
  })

  it('seats active and always threads on the floor instead of the thread pool', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          threads: [
            threadRow('th_active', 'The Siege', { status: 'active' }),
            threadRow('th_always', 'The Debt', { mode: 'always' }),
            threadRow('th_pending', 'The Amulet'),
          ],
          knn: [hit('th_active'), hit('th_always'), hit('th_pending')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(ok.floor.activeThreads.map((t) => t.id)).toEqual(['th_active'])
    expect(ok.floor.alwaysThreads.map((t) => t.id)).toEqual(['th_always'])
    expect(tracedIds(ok.bundles.threads)).toEqual(['th_pending'])
  })

  it('counts stale rows per type', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('en_1', 'Kara Vex', { stale: 1 })],
          lore: [loreRow('lo_1', 'A', { stale: 1 }), loreRow('lo_2', 'B', { stale: 1 })],
          happeningsStale: 3,
          threads: [threadRow('th_1', 'A')],
          chapters: [
            chapterRow('ch_1', 'A', { stale: 1 }),
            chapterRow('ch_2', 'B', { stale: 1 }),
            chapterRow('ch_3', 'C', { stale: 1 }),
            chapterRow('ch_4', 'D', { stale: 1 }),
          ],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    expect(expectOk(out).staleCounts).toEqual({
      entities: 1,
      lore: 2,
      happenings: 3,
      threads: 0,
      chapters: 4,
    })
  })

  it('excludes a stale row from every pool', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('en_stale', 'Drifted', { stale: 1 }),
            entityRow('en_fresh', 'Kara Vex'),
          ],
          lore: [loreRow('lo_stale', 'Drifted', { stale: 1 }), loreRow('lo_fresh', 'Veilstone')],
          happenings: [
            happeningRow('hp_stale', 'Drifted', { common: 1, stale: 1 }),
            happeningRow('hp_fresh', 'The bell rang', { common: 1 }),
          ],
          threads: [
            threadRow('th_stale', 'Drifted', { stale: 1 }),
            threadRow('th_fresh', 'The Amulet'),
          ],
          chapters: [
            chapterRow('ch_stale', 'Drifted', { stale: 1 }),
            chapterRow('ch_fresh', 'Chapter One'),
          ],
          knn: [
            hit('en_stale'),
            hit('en_fresh'),
            hit('lo_stale'),
            hit('lo_fresh'),
            hit('hp_stale'),
            hit('hp_fresh'),
            hit('th_stale'),
            hit('th_fresh'),
            hit('ch_stale'),
            hit('ch_fresh'),
          ],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    const ok = expectOk(out)
    // flagEmbeddingStaleOps only sets the flag; the row keeps its old vector and
    // vec0 still returns it, so every pool has to drop it explicitly.
    expect(tracedIds(ok.bundles.entities)).toEqual(['en_fresh'])
    expect(tracedIds(ok.bundles.lore)).toEqual(['lo_fresh'])
    expect(tracedIds(ok.bundles.happenings)).toEqual(['hp_fresh'])
    expect(tracedIds(ok.bundles.threads)).toEqual(['th_fresh'])
    expect(tracedIds(ok.bundles.chapters)).toEqual(['ch_fresh'])
  })

  it('suppresses a staged entity whose name appears in recent prose', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('stg_a', 'Mira', { status: 'staged' }),
            entityRow('stg_b', 'Dalen', { status: 'staged' }),
          ],
          knn: [hit('stg_a'), hit('stg_b')],
        }),
      }),
      params({ sceneEntityIds: [], recentProse: 'Mira stepped out of the shadows.' }),
    )

    const ok = expectOk(out)
    expect(tracedIds(ok.bundles.entities)).not.toContain('stg_a')
    expect(tracedIds(ok.bundles.entities)).toContain('stg_b')
    expect(ok.bundles.entities.selected.map((c) => c.renderedText)).toEqual([
      'Dalen (available to introduce): About Dalen.',
    ])
  })

  it('frames an off-scene active entity and a staged entity per canon', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('act_off', 'Mira', { description: 'A ranger.' }),
            entityRow('stg', 'Dalen', { status: 'staged', description: 'A smith.' }),
          ],
          knn: [hit('act_off'), hit('stg')],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    const ok = expectOk(out)
    expect(ok.bundles.entities.selected.map((c) => c.renderedText).sort()).toEqual([
      'Dalen (available to introduce): A smith.',
      'Mira (not in the scene): A ranger.',
    ])
  })

  // retrieval.md → Token estimation: the row is measured from its view, and carries that view
  // on to the template, so what renders is what was measured.
  it('measures an entity from its view and carries the very view it measured', async () => {
    const kael = 'char_00000000-0000-4000-8000-0000000000c1'
    const sword = 'item_00000000-0000-4000-8000-0000000000d1'
    const storeEntities = [
      makeEntity({
        id: kael,
        kind: 'character',
        name: 'Kael',
        state: {
          visual: { attire: 'a greatcoat' },
          equipped_items: [sword],
          inventory: [],
        } as never,
      }),
      makeEntity({ id: sword, kind: 'item', name: 'Sword', state: { at_location_id: null } }),
    ]
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow(kael, 'Kael', { description: 'A smuggler.' })],
          knn: [hit(kael)],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [], storeEntities }),
    )

    const ok = expectOk(out)
    const [row] = ok.bundles.entities.selected
    expect(row?.renderedText).toBe(
      'Kael (not in the scene): A smuggler.\nAttire: a greatcoat\nHolds:\n- [i00] Sword (equipped)',
    )
    expect(row?.kind === 'entity' && row.entity.state).toBe(ok.floor.views.byId.get(kael))
  })

  // Built over another scene, the views would place her where she was last seen.
  it("builds the floor's views over the pass's scene, so an in-scene character stands here", async () => {
    const storeEntities = [
      makeEntity({
        id: 'char_a',
        kind: 'character',
        name: 'Kara Vex',
        state: { current_location_id: 'loc_old' } as never,
      }),
      makeEntity({ id: 'loc_1', kind: 'location', name: 'The Hollow' }),
      makeEntity({ id: 'loc_old', kind: 'location', name: 'The Mill' }),
    ]
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('char_a', 'Kara Vex'),
            entityRow('loc_1', 'The Hollow', { kind: 'location' }),
          ],
        }),
      }),
      params({ currentLocationId: 'loc_1', storeEntities }),
    )

    const { floor } = expectOk(out)
    expect(floor.sceneEntities.map((e) => e.id)).toEqual(['char_a'])
    expect(floor.views.of('char_a', 'character').location).toEqual({
      id: 'loc_1',
      name: 'The Hollow',
      status: 'active',
    })
  })

  // The probe captures both beside the scores (probe.md → What gets captured); nothing else on
  // the candidate carries them, and the ranker reads neither.
  it("carries a thread's status and a chapter's sequence number on its candidate", async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          threads: [
            threadRow('th_1', 'The debt', { status: 'failed' }),
            threadRow('th_2', 'The toll', { status: 'resolved' }),
          ],
          chapters: [
            chapterRow('ch_1', 'The Long Road', { sequence: 7 }),
            chapterRow('ch_2', 'The Short Road', { sequence: 4 }),
          ],
          knn: [hit('th_1'), hit('th_2'), hit('ch_1'), hit('ch_2')],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    const { bundles } = expectOk(out)
    expect(bundles.threads.pool).toEqual([
      expect.objectContaining({ kind: 'thread', id: 'th_1', status: 'failed' }),
      expect.objectContaining({ kind: 'thread', id: 'th_2', status: 'resolved' }),
    ])
    expect(bundles.chapters.pool).toEqual([
      expect.objectContaining({ kind: 'chapter', id: 'ch_1', chapterNumber: 7 }),
      expect.objectContaining({ kind: 'chapter', id: 'ch_2', chapterNumber: 4 }),
    ])
  })

  // renderedText is the only string the ranker measures, so anything a block
  // would otherwise render beside a row has to live inside it — a chapter's
  // title is length the type budget never charged for once it sits on a
  // separate `##` line.
  it('carries the chapter title inside renderedText, ahead of summary and theme', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          chapters: [chapterRow('ch_1', 'The Long Road', { summary: 'She left.', theme: 'exile' })],
          knn: [hit('ch_1')],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    expect(expectOk(out).bundles.chapters.selected.map((c) => c.renderedText)).toEqual([
      'The Long Road\nShe left.\nexile',
    ])
  })

  // data-model.md → threads: "failed is distinct because lumping them together
  // loses useful information", and the whole thread pool is non-active, so a
  // lone title leaves a paid debt indistinguishable from an open one.
  it.each(['pending', 'resolved', 'failed'])(
    'carries a %s thread status inside renderedText',
    async (status) => {
      const out = await runRetrieval(
        deps({
          queryAll: makeQueryAll({
            threads: [threadRow('th_1', 'The debt', { status, description: 'Unpaid.' })],
            knn: [hit('th_1')],
          }),
        }),
        params({ sceneEntityIds: [], sceneCharacterIds: [] }),
      )

      expect(expectOk(out).bundles.threads.selected.map((c) => c.renderedText)).toEqual([
        `The debt (${status})\nUnpaid.`,
      ])
    },
  )

  // A null column must not leave its separator behind: "Mira: " reads to the
  // model as a truncated description rather than an absent one, and the ranker
  // charges the budget for the separator either way.
  it('drops the separator on a row whose nullable column is null', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('act_off', 'Mira', { description: null })],
          lore: [loreRow('lo_1', 'The Concord', { body: null })],
          threads: [threadRow('th_1', 'The debt', { description: null })],
          knn: [hit('act_off'), hit('lo_1'), hit('th_1')],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )

    const ok = expectOk(out)
    expect(ok.bundles.entities.selected.map((c) => c.renderedText)).toEqual([
      'Mira (not in the scene)',
    ])
    expect(ok.bundles.lore.selected.map((c) => c.renderedText)).toEqual(['The Concord'])
    expect(ok.bundles.threads.selected.map((c) => c.renderedText)).toEqual(['The debt (pending)'])
  })

  // Non-happening kinds no longer carry the field at all, so the aliasing this
  // once guarded is unrepresentable there; happenings still build one array per
  // candidate, and a shared instance would make every bump target every row.
  it('gives every happening candidate its own awarenessIds array', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          happenings: [happeningRow('hap_1', 'The bell rang'), happeningRow('hap_2', 'It rang on')],
          awareness: [awarenessRow('haw_1', 'hap_1'), awarenessRow('haw_2', 'hap_2')],
          knn: [hit('hap_1'), hit('hap_2')],
        }),
      }),
      params(),
    )

    const arrays = expectOk(out)
      .bundles.happenings.selected.filter(isHappeningCandidate)
      .map((c) => c.awarenessIds)
    expect(arrays).toHaveLength(2)
    expect(arrays[0]).not.toBe(arrays[1])
  })

  it('drops the awareness pin on a common-knowledge happening, and only there', async () => {
    const pinOf = async (common: 0 | 1) => {
      const out = await runRetrieval(
        deps({
          queryAll: makeQueryAll({
            happenings: [happeningRow('hap_1', 'The bell rang', { common })],
            awareness: [awarenessRow('haw_1', 'hap_1', { pin: 0.9 })],
            knn: [hit('hap_1')],
          }),
        }),
        params(),
      )
      return expectOk(out)
        .bundles.happenings.selected.filter(isHappeningCandidate)
        .find((c) => c.id === 'hap_1')?.pinSignal
    }

    // Nothing in the schema stops a common-knowledge row from carrying awareness
    // rows too, and canon says it carries no decay_resistance signal.
    expect(await pinOf(1)).toBe(0)
    // Positive control: the same awareness row pins a non-common happening.
    expect(await pinOf(0)).toBe(0.9)
  })

  it('admits a common-knowledge happening that has no awareness row', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          happenings: [happeningRow('hap_1', 'The bell rang', { common: 1 })],
          awareness: [],
          knn: [hit('hap_1', 0.2)],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    const trace = ok.bundles.happenings.traces.find((t) => t.id === 'hap_1')
    expect(trace).toBeDefined()
    expect(trace?.pinSignal).toBe(0)
    expect(trace?.recencyFactor).toBe(1)
    expect(ok.bundles.happenings.selected.filter(isHappeningCandidate)[0].commonKnowledge).toBe(
      true,
    )
  })

  it('excludes a happening no in-scene awareness row came back for', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          happenings: [
            happeningRow('hap_private', 'A secret', { occurredAt: 'e1' }),
            happeningRow('hap_open', 'The bell rang', { common: 1 }),
          ],
          // loadAwarenessForScene filters on character_id IN (sceneCharacterIds),
          // so an out-of-scene row simply never comes back.
          awareness: [],
          knn: [hit('hap_private'), hit('hap_open')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(tracedIds(ok.bundles.happenings)).not.toContain('hap_private')
    expect(tracedIds(ok.bundles.happenings)).toContain('hap_open')
  })

  it('reports injectedAwarenessIds for every selected happening', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          happenings: [happeningRow('hap_1', 'The blade', { occurredAt: 'e1' })],
          awareness: [awarenessRow('haw_1', 'hap_1', { pin: 0.5, source: 'Kara saw it' })],
          knn: [hit('hap_1')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(ok.bundles.happenings.selected.map((c) => c.id)).toContain('hap_1')
    expect(ok.injectedAwareness).toEqual([{ id: 'haw_1', retrievalCount: 0 }])
    // decay_resistance rides in from the awareness row, not the happening.
    expect(ok.bundles.happenings.traces[0].pinSignal).toBe(0.5)
  })

  // Two in-scene characters aware of one event is the ordinary production shape,
  // and the only one where the per-happening bucket holds more than one row.
  it('folds every in-scene holder of one happening into its ids, pin and text', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('char_b', 'Mira'), entityRow('char_a', 'Kara')],
          happenings: [
            happeningRow('hap_1', 'The oath', {
              description: 'An oath was sworn.',
              occurredAt: 'e1',
            }),
          ],
          awareness: [
            awarenessRow('haw_b', 'hap_1', {
              characterId: 'char_b',
              pin: 0.7,
              source: 'heard it in the square',
            }),
            awarenessRow('haw_a', 'hap_1', {
              characterId: 'char_a',
              pin: 0.2,
              source: 'witnessed firsthand',
            }),
          ],
          knn: [hit('hap_1')],
        }),
      }),
      params({ sceneCharacterIds: ['char_a', 'char_b'], sceneEntityIds: [] }),
    )

    const ok = expectOk(out)
    expect(ok.injectedAwareness).toEqual([
      { id: 'haw_b', retrievalCount: 0 },
      { id: 'haw_a', retrievalCount: 0 },
    ])
    const selected = ok.bundles.happenings.selected
      .filter(isHappeningCandidate)
      .find((c) => c.id === 'hap_1')
    // No chapter is closed, so both holders read age 0 and the tie goes to the larger pin.
    expect(selected?.pinSignal).toBe(0.7)
    // retrieval.md → POV-awareness scope: every holder by name and source, not just the first
    // bucket entry, on one line sorted by name.
    expect(selected?.renderedText).toBe(
      'The oath\nAn oath was sworn.\nKnown to: Kara (witnessed firsthand); Mira (heard it in the square)',
    )
  })

  it('boosts a happening inside the entry range of a selected chapter', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          chapters: [chapterRow('chap_1', 'Chapter One')],
          chapterRanges: [['chap_1', 1, 'e1']],
          happenings: [
            happeningRow('hap_in', 'The blade', { common: 1, occurredAt: 'e1' }),
            happeningRow('hap_out', 'The bell', { common: 1, occurredAt: 'e9' }),
          ],
          knn: [hit('chap_1'), hit('hap_in'), hit('hap_out')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    expect(ok.bundles.chapters.selected.map((c) => c.id)).toContain('chap_1')
    expect(ok.bundles.chapters.traces[0].displayName).toBe('Chapter One')
    const boosted = (id: string) =>
      ok.bundles.happenings.traces.find((t) => t.id === id)?.chapterBoostApplied
    expect(boosted('hap_in')).toBe(true)
    expect(boosted('hap_out')).toBe(false)
  })
})

describe('runRetrieval — timings', () => {
  const STAGES = ['syncMs', 'embedMs', 'knnMs', 'rankMs'] as const

  it('reports a finite non-negative duration for the pass and each stage', async () => {
    const ok = expectOk(
      await runRetrieval(
        deps({
          queryAll: makeQueryAll({
            entities: [entityRow('char_b', 'Mira')],
            knn: [hit('char_b')],
          }),
        }),
        params(),
      ),
    )

    for (const key of ['totalMs', ...STAGES] as const) {
      expect(Number.isFinite(ok.timings[key]), key).toBe(true)
      expect(ok.timings[key], key).toBeGreaterThanOrEqual(0)
    }
  })

  // Each injectable stage burns a distinct span, so a clock wrapped around the
  // wrong one reads under its own floor. A busy-wait rather than a timer:
  // setTimeout is scheduled off a coarser clock than performance.now() and can
  // return marginally short of its delay, which made a timer-based floor flake.
  it('attributes each stage its own span, all of them inside the total', async () => {
    const spin = (ms: number) => {
      const until = performance.now() + ms
      while (performance.now() < until) {
        /* hold the same clock the timings are measured with */
      }
    }
    const SYNC_MS = 20
    const EMBED_MS = 10
    const KNN_MS = 1

    const rows = { entities: [entityRow('char_b', 'Mira')], knn: [hit('char_b')] }
    const inner = makeQueryAll(rows)
    const ok = expectOk(
      await runRetrieval(
        deps({
          queryAll: async (sql, bound) => {
            if (sql.includes('MATCH')) spin(KNN_MS)
            return inner(sql, bound)
          },
          loadStaleRows: async () => [
            { kind: 'entity', id: 'char_b', branchId: 'br_1', fields: ['Mira', null] },
          ],
          embedRows: async () => {
            spin(SYNC_MS)
            return []
          },
          embedTexts: async (texts) => {
            spin(EMBED_MS)
            return { vectors: texts.map(() => Float32Array.from([1, 0])), dim: DIM }
          },
        }),
        params(),
      ),
    )

    expect(ok.timings.syncMs).toBeGreaterThanOrEqual(SYNC_MS)
    expect(ok.timings.embedMs).toBeGreaterThanOrEqual(EMBED_MS)
    // One KNN pass per present query per type; the floor is one pass' worth.
    expect(ok.timings.knnMs).toBeGreaterThanOrEqual(KNN_MS)
    const stages = STAGES.reduce((sum, key) => sum + ok.timings[key], 0)
    expect(stages).toBeLessThanOrEqual(ok.timings.totalMs)
    expect(ok.timings.totalMs).toBeGreaterThanOrEqual(SYNC_MS + EMBED_MS + KNN_MS)
  })
})

describe('runRetrieval — selected location ids', () => {
  it('reports which selected entity rows are places, and only those', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [
            entityRow('loc_market', 'The Market', { kind: 'location' }),
            entityRow('char_b', 'Mira'),
          ],
          knn: [hit('loc_market'), hit('char_b')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    // Positive control: both rows were selected, so the exclusion below is
    // about EntityKind rather than about one row missing the bundle.
    expect(ok.bundles.entities.selected.map((c) => c.id).sort()).toEqual(['char_b', 'loc_market'])
    expect(ok.selectedLocationIds).toEqual(['loc_market'])
  })

  it('omits a place the ranker never seated', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('loc_market', 'The Market', { kind: 'location' })],
          knn: [hit('loc_market')],
        }),
      }),
      // A budget under the entity type overhead seats nothing at all.
      params({ budgets: { ...BASE.budgets, entities: 1 } }),
    )

    const ok = expectOk(out)
    expect(ok.bundles.entities.selected).toEqual([])
    expect(ok.selectedLocationIds).toEqual([])
    // Positive control: the same row is reported once its budget admits it.
    expect(
      expectOk(
        await runRetrieval(
          deps({
            queryAll: makeQueryAll({
              entities: [entityRow('loc_market', 'The Market', { kind: 'location' })],
              knn: [hit('loc_market')],
            }),
          }),
          params(),
        ),
      ).selectedLocationIds,
    ).toEqual(['loc_market'])
  })
})

// The index derives from source rows the pass already loaded; this pins that
// derivation through its one consumer: the happening keyword surface.
describe('runRetrieval — name/keyword index', () => {
  it('boosts a happening whose awareness source names a branch entity', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('char_a', 'Kara Vex')],
          happenings: [
            happeningRow('hap_named', 'The oath'),
            happeningRow('hap_plain', 'The bell'),
          ],
          awareness: [
            awarenessRow('haw_1', 'hap_named', { source: 'Kara Vex swore it' }),
            awarenessRow('haw_2', 'hap_plain', { source: 'someone rang it' }),
          ],
          knn: [hit('hap_named'), hit('hap_plain')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    const boost = (id: string) =>
      ok.bundles.happenings.traces.find((t) => t.id === id)?.kwBoostValue
    expect(boost('hap_named')).toBeGreaterThan(0)
    // Negative control: an awareness source naming nothing in the index.
    expect(boost('hap_plain')).toBe(0)
  })
})

describe('runRetrieval — keyword boost', () => {
  const twoLoreRows = () =>
    makeQueryAll({
      lore: [
        loreRow('lore_hit', 'The Veil', { keywords: ['Veilstone'] }),
        loreRow('lore_miss', 'The Drift', { keywords: ['Driftmark'] }),
      ],
      knn: [hit('lore_hit'), hit('lore_miss')],
    })

  it('matches the candidate keyword surface against the scan text', async () => {
    const out = await runRetrieval(
      deps({ queryAll: twoLoreRows() }),
      params({ scanText: 'The Veilstone hummed under her hand.' }),
    )

    const ok = expectOk(out)
    const boost = (id: string) => ok.bundles.lore.traces.find((t) => t.id === id)?.kwBoostValue
    expect(boost('lore_hit')).toBeGreaterThan(0)
    expect(boost('lore_miss')).toBe(0)
  })

  // The digest is synthetic text (entity names, location, thread titles), not
  // something the prose said — matching it manufactures a hit every turn.
  it('does not boost on a term reaching only the structural digest', async () => {
    const out = await runRetrieval(
      deps({ queryAll: twoLoreRows() }),
      // The era name reaches the query stack through Q2 only.
      params({ query: { eraName: 'Veilstone' }, scanText: 'I ask about the amulet.' }),
    )

    expect(expectOk(out).bundles.lore.traces.find((t) => t.id === 'lore_hit')?.kwBoostValue).toBe(0)
  })

  // Q3 selects top-K sentences: a proper noun in a sentence it skipped must still fire.
  it('boosts on prose Q3 left out of its extract', async () => {
    const out = await runRetrieval(
      deps({ queryAll: twoLoreRows() }),
      params({
        scanText: `${'Rain fell over the long grey afternoon. '.repeat(12)}The Veilstone hummed.`,
      }),
    )

    expect(
      expectOk(out).bundles.lore.traces.find((t) => t.id === 'lore_hit')?.kwBoostValue,
    ).toBeGreaterThan(0)
  })

  it('keeps ranking a lore row whose keywords blob is unusable', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          lore: [
            loreRow('lore_broken', 'The Veil', { rawKeywords: '{' }),
            loreRow('lore_scalar', 'The Drift', { rawKeywords: '"amulet"' }),
            loreRow('lore_ok', 'The Relic', { keywords: ['amulet'] }),
          ],
          knn: [hit('lore_broken'), hit('lore_scalar'), hit('lore_ok')],
        }),
      }),
      params(),
    )

    const ok = expectOk(out)
    const boost = (id: string) => ok.bundles.lore.traces.find((t) => t.id === id)?.kwBoostValue
    expect(boost('lore_ok')).toBeGreaterThan(0)
    expect(boost('lore_broken')).toBe(0)
    // A JSON scalar parses fine but is not a term list.
    expect(boost('lore_scalar')).toBe(0)
  })

  it('matches a decomposed keyword against composed scan prose', async () => {
    // matchTerms NFC-normalizes its haystack but not its terms, so a keyword
    // stored decomposed never matches composed prose unless the term is
    // normalized the same way.
    const nfd = `Zoe${String.fromCodePoint(0x308)}`
    const nfc = nfd.normalize('NFC')
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          lore: [
            loreRow('lore_nfd', 'The Sister', { keywords: [nfd] }),
            loreRow('lore_ascii', 'The Relic', { keywords: ['amulet'] }),
          ],
          knn: [hit('lore_nfd'), hit('lore_ascii')],
        }),
      }),
      params({ scanText: `I ask ${nfc} about the amulet.` }),
    )

    const ok = expectOk(out)
    const boost = (id: string) => ok.bundles.lore.traces.find((t) => t.id === id)?.kwBoostValue
    expect(boost('lore_ascii')).toBeGreaterThan(0)
    expect(boost('lore_nfd')).toBeGreaterThan(0)
  })

  // retrieval.md → Keywords schema: "Keyword on `name` and `entities.keywords`".
  it('boosts an entity on a keyword its name does not contain', async () => {
    const boostFor = async (keywords: string[]) => {
      const out = await runRetrieval(
        deps({
          queryAll: makeQueryAll({
            entities: [entityRow('char_a', 'Kara Vex', { keywords })],
            knn: [hit('char_a')],
          }),
        }),
        // Cleared: BASE puts char_a in scene, and the structural floor seats an
        // in-scene entity outside the ranker pool, where nothing is boosted.
        params({
          scanText: 'The grey wolf watched from the ridge.',
          sceneEntityIds: [],
          sceneCharacterIds: [],
        }),
      )
      return expectOk(out).bundles.entities.traces.find((t) => t.id === 'char_a')?.kwBoostValue
    }
    expect(await boostFor(['the grey wolf'])).toBeGreaterThan(0)
    // Same prose, no matching alias: the boost is the keyword's, not the scan text's.
    expect(await boostFor(['the innkeeper'])).toBe(0)
  })

  // entities.priority orders keyword-inject overflow and nothing else — feeding
  // pin_signal is lore's own second effect, done by the next branch down in run.ts.
  it('leaves an entity pin_signal at zero however high its priority', async () => {
    const out = await runRetrieval(
      deps({
        queryAll: makeQueryAll({
          entities: [entityRow('char_a', 'Kara Vex', { priority: 99 })],
          knn: [hit('char_a')],
        }),
      }),
      params({ sceneEntityIds: [], sceneCharacterIds: [] }),
    )
    expect(expectOk(out).bundles.entities.traces.find((t) => t.id === 'char_a')?.pinSignal).toBe(0)
  })
})

describe('runRetrieval — keyword injection', () => {
  const injecting = {
    mode: 'inject' as const,
    budgetShare: 0.5,
    cascade: false,
    cascadeMaxDepth: 2,
  }

  it('seats a lore row the KNN never returned', async () => {
    const queryAll = makeQueryAll({
      lore: [loreRow('lore_far', 'The Aetherium', { keywords: ['aetherium'] })],
      knn: [],
    })

    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({ keywordRetrieval: injecting, scanText: 'The aetherium hums below.' }),
      ),
    )

    expect(out.bundles.lore.selected.map((c) => c.id)).toEqual(['lore_far'])
    // It never reached the ranker, so it files as a keyword injection and NOT as
    // a candidate — no invented sim_blend or final_score.
    expect(out.bundles.lore.traces).toEqual([])
    expect(out.keywordInjections.map((i) => i.row.id)).toEqual(['lore_far'])
  })

  it('seats nothing under the default boost mode', async () => {
    const queryAll = makeQueryAll({
      lore: [loreRow('lore_far', 'The Aetherium', { keywords: ['aetherium'] })],
      knn: [],
    })

    const out = expectOk(
      await runRetrieval(deps({ queryAll }), params({ scanText: 'The aetherium hums below.' })),
    )

    expect(out.bundles.lore.selected).toEqual([])
    expect(out.keywordInjections).toEqual([])
  })

  it('charges the seat against the type budget the ranked rows then compete for', async () => {
    // Real prose, never 'x'.repeat(n): tiktoken's byte-pair loop treats it as one word
    // and costs ~620 ms (lessons-learned → Token-counting fixtures must be prose).
    const seatBody = 'The engine drowned under the tide and has hummed there since.'
    const rankedBody = `${seatBody} Its keepers left no ledger, no name, and no way back up.`
    // Budget priced off the fixture rather than guessed: the seat must fit in
    // budgetShare (half), and the larger ranked row must not fit in what is left.
    const loreBudget = 2 * (countTokens(`Seat\n${seatBody}`) + RANKER_DEFAULTS.typeOverhead.lore)
    const queryAll = makeQueryAll({
      lore: [
        loreRow('lore_seat', 'Seat', { keywords: ['aetherium'], body: seatBody }),
        loreRow('lore_ranked', 'Ranked', { body: rankedBody }),
      ],
      knn: [hit('lore_ranked')],
    })

    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({
          keywordRetrieval: injecting,
          budgets: { ...BASE.budgets, lore: loreBudget },
          scanText: 'The aetherium hums below.',
        }),
      ),
    )

    expect(out.bundles.lore.selected.map((c) => c.id)).toEqual(['lore_seat'])
    expect(out.bundles.lore.traces[0].dropReason).toBe('over_budget')
  })

  it('does not seat an entity the structural floor already holds', async () => {
    const queryAll = makeQueryAll({
      entities: [entityRow('char_a', 'Kael', { keywords: ['the ferryman'] })],
      knn: [],
    })

    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({ keywordRetrieval: injecting, scanText: 'You pay the ferryman.' }),
      ),
    )

    // char_a is BASE.sceneEntityIds, so the floor seated it before the pre-pass.
    expect(out.keywordInjections).toEqual([])
  })

  it('reports an injected location through selectedLocationIds', async () => {
    const queryAll = makeQueryAll({
      entities: [entityRow('loc_1', 'The Hollow', { kind: 'location' })],
      knn: [],
    })

    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({
          keywordRetrieval: injecting,
          sceneEntityIds: [],
          sceneCharacterIds: [],
          scanText: 'Rain over The Hollow.',
        }),
      ),
    )

    expect(out.selectedLocationIds).toEqual(['loc_1'])
  })

  // Vault Room's own mode is auto: its wing's disabling reaches it through the store's tree.
  it('does not seat a place disabled through an ancestor that the scan text names', async () => {
    const queryAll = makeQueryAll({
      entities: [
        entityRow('loc_room', 'Vault Room', { kind: 'location' }),
        entityRow('loc_hall', 'Vault Hall', { kind: 'location' }),
      ],
      knn: [],
    })

    const out = expectOk(
      await runRetrieval(
        deps({ queryAll }),
        params({
          keywordRetrieval: injecting,
          sceneEntityIds: [],
          sceneCharacterIds: [],
          storeEntities: [
            makeEntity({
              id: 'loc_wing',
              kind: 'location',
              name: 'Vault Wing',
              injectionMode: 'disabled',
            }),
            makeEntity({
              id: 'loc_room',
              kind: 'location',
              name: 'Vault Room',
              state: { parent_location_id: 'loc_wing' },
            }),
            makeEntity({ id: 'loc_hall', kind: 'location', name: 'Vault Hall' }),
          ],
          scanText: 'Rain over the Vault Room and the Vault Hall.',
        }),
      ),
    )

    expect(out.keywordInjections.map((i) => i.row.id)).toEqual(['loc_hall'])
    expect(out.selectedLocationIds).toEqual(['loc_hall'])
  })
})
