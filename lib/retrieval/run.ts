import {
  chunked,
  knnQuery,
  vecTableName,
  vectorsByIdQuery,
  type CharacterState,
  type Entity,
  type RetrievalStage,
  type VecTargetKind,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { EmbedderCancelledError, type EmbedderErrorKind } from '@/lib/embedder'
import { messageOf } from '@/lib/thrown'
import { countTokens } from '@/lib/tokens'
import { placeModes, stateOf } from '@/lib/world'

import { loadAwarenessForScene, type AwarenessRow } from './awareness'
import {
  characterChaptersOld,
  happeningAge,
  threadChaptersOld,
  type ChapterAgeIndex,
} from './chapters-old'
import { KNN_K, RANKER_DEFAULTS, REDUNDANCY_K } from './constants'
import { decodeVector } from './decode-vector'
import { buildKeywordInjections, type KeywordRetrievalSettings } from './injection'
import { entityNameIndexFrom, matchTerms, normalizeTerm, type EntityNameIndex } from './name-index'
import {
  buildStructuralFloor,
  filterEntityPool,
  filterLorePool,
  filterThreadPool,
  FLOOR_SEATABLE_KINDS,
  poolIdsFromKnn,
  type KnnHit,
  type StructuralFloor,
} from './pools'
import {
  buildQueryStack,
  distributeQueryVectors,
  type QueryStack,
  type QueryStackInput,
} from './queries'
import { rankAll, rankPerType } from './ranker'
import {
  entityRenderedText,
  happeningKnowersLine,
  lines,
  loreRenderedText,
  measuredEntity,
} from './rendered-text'
import {
  countStaleHappenings,
  loadChapterRanges,
  loadHappeningRows,
  loadSourceRows,
  staleCountsOf,
  type LoadedHappeningRow,
  type SourceRows,
  type Stale,
} from './source-rows'
import { classifyEmbedderFailure, runSyncStage, type SyncStageDeps } from './sync'
import {
  isHappeningCandidate,
  RETRIEVAL_TYPES,
  TYPE_OF_KIND,
  type Candidate,
  type KeywordInjection,
  type QueryAll,
  type RankedType,
  type RetrievalType,
} from './types'
import { cosine, VectorInvariantError } from './vector'

// branchIds is omitted deliberately: runRetrieval derives the sync scope from
// params.branchId, so a caller cannot declare one branch and retrieve another —
// the mismatch that would sync nothing and then KNN an unsynced index.
export type RetrievalDeps = Omit<SyncStageDeps, 'branchIds'> & {
  queryAll: QueryAll
  embedTexts: (
    texts: string[],
    abortSignal?: AbortSignal,
  ) => Promise<{ vectors: Float32Array[]; dim: number }>
  /** Recount and publish the story-wide stale total after this pass clears rows. */
  onRowsSynced?: () => Promise<void>
}

export type RetrievalParams = {
  branchId: string
  modelId: string
  dim: number
  budgets: Record<RetrievalType, number>
  /** The floor supplies the scene / location / thread lines, so they are not accepted here. */
  query: Omit<QueryStackInput, 'sceneEntityNames' | 'currentLocationName' | 'activeThreadTitles'>
  sceneCharacterIds: readonly string[]
  sceneEntityIds: readonly string[]
  currentLocationId: string | null
  /**
   * The branch's store entities: source rows carry no state, so the floor builds this pass's scene
   * views from these, reading factions and items, and reads the place tree off them for the places
   * disabled around the scene; entity rows are measured and rendered by them.
   */
  storeEntities: readonly Entity[]
  /** Un-classified buffer prose, for Layer-A suppression. */
  recentProse: string
  /**
   * The keyword haystack (retrieval.md → Keyword scan surface). Independent of
   * `query` by design — see buildScanText.
   */
  scanText: string
  /**
   * retrieval.md → Keyword injection. The whole block, not just `mode`: cap,
   * depth and mode are read together, so splitting invites a mode with no budget.
   */
  keywordRetrieval: KeywordRetrievalSettings
}

/**
 * Wall-clock cost of one pass, in ms, for the AC7 timing log. The four stages
 * are disjoint sub-spans of `totalMs`; what is left over is the branch-wide
 * source-row, awareness and chapter-range reads plus floor and query-stack
 * assembly. The happenings source-row read is not among them — see `knnMs`.
 */
export type RetrievalTimings = {
  totalMs: number
  /** Blocking embed of every row a classifier dirtied since the last pass. */
  syncMs: number
  /** The one embedder call behind the query stack's one to six live queries. */
  embedMs: number
  /**
   * Wall-clock span covering every vec0 KNN round trip, plus the happenings
   * pool's own reads — its source rows and admitted vectors sit inside the
   * same span because chapter seating has to precede them. Not a sum of the
   * calls: they overlap, so summing would exceed the elapsed time.
   */
  knnMs: number
  /**
   * Keyword pre-pass, scoring, sort, MMR and token estimate — one span:
   * tokenization runs inside MMR's kept-row map (disjoint sub-spans above).
   */
  rankMs: number
}

/** Blocking failure from either embedder call the pass makes — the sync's or the query's. */
export type RetrievalFailure = {
  reason: EmbedderErrorKind
  detail: string
  /**
   * Rows the sync stage was trying to embed. Null when there is no magnitude to
   * report: the dirty set itself failed to load, or the sync succeeded and the
   * query embed is what failed.
   */
  staleCount: number | null
}

/**
 * A bump target and the count it increments. The prior count travels with the
 * id because the pass has already read the row: the handler would otherwise
 * re-read one row per bump purely to learn the value it is about to add to.
 */
export type InjectedAwareness = { id: string; retrievalCount: number }

/**
 * retrieval.md → Redundancy: ratio = |topK ∩ floor.seatedIds| / |topK|, k the
 * realised cut size (below REDUNDANCY_K only on a too-small corpus). Positionally
 * aligned with `queries.specs`; null on a fixed slot and on an empty top-K.
 */
export type QueryRedundancy = { ratio: number; k: number }

/**
 * Whatever the pass reached before it failed. The probe captures failed passes
 * too (probe.md → Failed captures) and a capture with no queries is evidence of
 * nothing; a sync-stage failure genuinely reached none of it, hence the nulls.
 */
export type RetrievalPartial = {
  /** The boundary the pass last crossed; monotonic. */
  stage: RetrievalStage
  queries: QueryStack | null
  floor: StructuralFloor | null
  bundles: Partial<Record<RetrievalType, RankedType>>
  /**
   * Every keyword match, seated or cut (probe.md → Keyword injections). Empty
   * under `mode='boost'`, and on a pass that failed before ranking started.
   */
  keywordInjections: readonly KeywordInjection[]
  queryRedundancy: readonly (QueryRedundancy | null)[]
}

/**
 * A non-embedder throw from the pass, wrapped so the phase can capture how far it got
 * (probe.md → When a capture is written). The phase rethrows `cause`, never this: the run
 * must still fail as the orchestrator fault it is (generation-pipeline.md → Fatal error categories).
 */
export class RetrievalFaultError extends Error {
  readonly stage: RetrievalStage
  readonly partial: RetrievalPartial

  constructor(cause: unknown, stage: RetrievalStage, partial: RetrievalPartial) {
    super(`retrieval failed at ${stage}: ${messageOf(cause)}`, { cause })
    this.name = 'RetrievalFaultError'
    this.stage = stage
    this.partial = partial
  }
}

export type RetrievalOutcome =
  | {
      ok: true
      floor: StructuralFloor
      bundles: Record<RetrievalType, RankedType>
      queries: QueryStack
      /**
       * Every keyword match, seated or cut (probe.md → Keyword injections).
       * Empty under `keywordRetrieval.mode='boost'`.
       */
      keywordInjections: readonly KeywordInjection[]
      queryRedundancy: readonly (QueryRedundancy | null)[]
      /**
       * A tripwire, not a report. The sync stage is blocking and clears the flag
       * on every row it embeds, so each count here is structurally 0 — a
       * non-zero one means the sync's scope or its ops missed rows.
       */
      staleCounts: Record<RetrievalType, number>
      /**
       * Awareness rows behind every selected happening — retrieval_count
       * targets. Duplicate-free by construction (disjoint per-happening
       * buckets, each happening selected once), which is what lets the caller
       * bump one counter per element without de-duplicating first.
       */
      injectedAwareness: InjectedAwareness[]
      /**
       * Which of `bundles.entities.selected` are places, in selection order; the
       * generation context lists them in `locationIds`.
       */
      selectedLocationIds: string[]
      timings: RetrievalTimings
    }
  /**
   * The user stopped the turn. Its own arm so "a cancel is not an embedder fault" is
   * the compiler's rule to keep: reading `failure` means handling this first.
   */
  | { ok: false; cancelled: true; partial: RetrievalPartial }
  | { ok: false; cancelled?: false; failure: RetrievalFailure; partial: RetrievalPartial }

/** The ok arm alone — what a caller holds once it has checked `ok`. */
export type RetrievalSuccess = Extract<RetrievalOutcome, { ok: true }>

const KINDS = Object.keys(TYPE_OF_KIND) as VecTargetKind[]

// A dim family only exists once the sync stage has embedded something into it,
// so an absent table is a cold start, not a fault: a story that needs no lead
// entity (creative mode, third person) embeds nothing at creation, and vec0
// answers the first turn's KNN with an opaque "no such table". Checked rather
// than caught so a genuine SQL fault still surfaces.
async function loadExistingVecTables(
  queryAll: RetrievalDeps['queryAll'],
  dim: number,
): Promise<ReadonlySet<string>> {
  // Unchunked: one bind per VecTargetKind, so this list is five long.
  const names = KINDS.map((kind) => vecTableName(kind, dim))
  const rows = await queryAll(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${names.map(() => '?').join(', ')})`,
    names,
  )
  return new Set(rows.map((row) => String(row[0])))
}

export async function runRetrieval(
  deps: RetrievalDeps,
  params: RetrievalParams,
): Promise<RetrievalOutcome> {
  // Threaded rather than returned: the catch below reports progress from a throw at
  // any depth of the pass, which no return value can reach.
  const partial: RetrievalPartial = {
    stage: 'sync',
    queries: null,
    floor: null,
    bundles: {},
    keywordInjections: [],
    queryRedundancy: [],
  }
  try {
    return await runRetrievalPass(deps, params, partial)
  } catch (error) {
    // Only the vector-invariant family means "this branch's stored vectors do not
    // match the model this pass reads" — that one takes the embedder surface,
    // Switch embedder. A SQL fault, a dead IPC bridge or a bug in the ranker
    // means nothing of the sort, and routing it here would offer a full re-index
    // as the fix for a locked database.
    if (error instanceof VectorInvariantError) {
      return {
        ok: false,
        failure: { ...classifyEmbedderFailure(error), staleCount: null },
        partial,
      }
    }
    throw new RetrievalFaultError(error, partial.stage, partial)
  }
}

async function runRetrievalPass(
  deps: RetrievalDeps,
  params: RetrievalParams,
  partial: RetrievalPartial,
): Promise<RetrievalOutcome> {
  const startedAt = performance.now()

  // No KNN without a preceding sync (retrieval.md → Compute lifecycle), and
  // every read below depends on the embedding_stale flags this clears.
  const sync = await runSyncStage({ ...deps, branchIds: [params.branchId] })
  const syncMs = performance.now() - startedAt
  // Ahead of the failure return, and revalidated rows count: both a failed embed and a
  // revalidate-only pass leave cleaned rows with no later recount, stranding a stale total.
  if (sync.revalidated > 0 || (sync.ok && sync.embedded > 0)) {
    try {
      await deps.onRowsSynced?.()
    } catch (error) {
      // Reporting, not a gate: the rows are committed either way, and letting a
      // recount fault escape would replace the embedder diagnosis below with it.
      logger.warn('retrieval.status_sink_failed', {
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
  if (!sync.ok) {
    if (sync.cancelled) return { ok: false, cancelled: true, partial }
    return {
      ok: false,
      failure: { reason: sync.reason, detail: sync.detail, staleCount: sync.staleCount },
      partial,
    }
  }

  partial.stage = 'source_load'
  // Independent of one another and of the query embed: only the sync above has
  // to precede them. Sequential awaits cost a full IPC round trip each on
  // desktop, where the reads themselves overlap freely.
  const [sourceRows, awareness, chapterRanges, existingVecTables, happeningsStale] =
    await Promise.all([
      loadSourceRows(deps.queryAll, params.branchId),
      loadAwarenessForScene(deps.queryAll, params.branchId, params.sceneCharacterIds),
      loadChapterRanges(deps.queryAll, params.branchId),
      loadExistingVecTables(deps.queryAll, params.dim),
      countStaleHappenings(deps.queryAll, params.branchId),
    ])
  partial.stage = 'floor_queries'
  const index = entityNameIndexFrom(sourceRows.entities)
  // Around the same location the prompt's map is built from, so a place the map hides stays out
  // of the `always` seat, the pools and keyword injection.
  const modes = placeModes(params.storeEntities, params.currentLocationId)
  const disabledPlaceIds = new Set(
    params.storeEntities
      .filter((e) => e.kind === 'location' && modes.isDisabled(e.id))
      .map((e) => e.id),
  )

  const floor = buildStructuralFloor({
    entities: sourceRows.entities,
    storeEntities: params.storeEntities,
    lore: sourceRows.lore,
    threads: sourceRows.threads,
    sceneEntityIds: params.sceneEntityIds,
    currentLocationId: params.currentLocationId,
    disabledPlaceIds,
  })
  partial.floor = floor

  const queries = buildQueryStack({
    ...params.query,
    sceneEntityNames: floor.sceneEntities.map((e) => e.name),
    currentLocationName: floor.currentLocation?.name ?? null,
    activeThreadTitles: floor.activeThreads.map((t) => t.title),
  })
  partial.queries = queries
  // Set with the stack, not the measurement: a failure before KNN would otherwise
  // leave populated specs beside a length-0 array that consumers read positionally.
  partial.queryRedundancy = queries.specs.map(() => null)

  partial.stage = 'query_embed'
  const embedStartedAt = performance.now()
  const embed = await embedQueries(deps, params, queries.embedTexts)
  const embedMs = performance.now() - embedStartedAt
  if (!embed.ok) {
    if (embed.cancelled) return { ok: false, cancelled: true, partial }
    return { ok: false, failure: embed.failure, partial }
  }

  const queryVectors = distributeQueryVectors(embed.vectors, queries.presence)

  const poolCtx = {
    existingVecTables,
    queryVectors,
    index,
    floor,
    sourceRows,
    happenings: [] as readonly LoadedHappeningRow[],
    awareness,
    chapterAges: chapterRanges.ages,
    lastSeenAtByCharacter: new Map(
      params.storeEntities.flatMap((e) =>
        e.kind === 'character' ? [[e.id, stateOf(e, 'character').lastSeenAt] as const] : [],
      ),
    ),
    recentProse: params.recentProse,
    disabledPlaceIds,
    scanText: params.scanText,
  }

  // A literal, not a built-up Record, so a missing key is a build error here
  // rather than an undefined pool rankPerType throws on. RetrievalType derives
  // from TYPE_OF_KIND, so a kind added there fails this until it is seated.
  const pools: Record<RetrievalType, Candidate[]> = {
    entities: [],
    lore: [],
    happenings: [],
    threads: [],
    chapters: [],
  }
  partial.stage = 'knn'
  // Wall-clock, not a sum of per-call spans: the kinds and the one to six query
  // vectors inside each now overlap, so summing them would exceed the elapsed
  // time and break RetrievalTimings' disjoint-sub-span contract. Happenings sit
  // out this batch — their pool depends on which chapters win budget.
  const knnStartedAt = performance.now()
  const built = await Promise.all(
    KINDS.filter((kind) => kind !== 'happening').map(
      async (kind) => [kind, await buildPool(deps, params, { ...poolCtx, kind })] as const,
    ),
  )
  let knnMs = performance.now() - knnStartedAt
  for (const [kind, pool] of built) pools[TYPE_OF_KIND[kind]] = pool.candidates

  // Off perQueryHits (KNN's raw rows), not pool.candidates — assembleCandidates already
  // filtered those, so the ratio would intersect an empty set and report 0 throughout.
  // Cut is global across seatable kinds — per-kind dilutes by kinds that rarely reach the floor.
  const hitsByQuery: KnnHit[][] = queries.specs.map(() => [])
  for (const [kind, pool] of built) {
    if (!FLOOR_SEATABLE_KINDS.has(kind)) continue
    pool.perQueryHits.forEach((hits, i) => hitsByQuery[i]?.push(...hits))
  }
  const queryRedundancy = queries.slots.map((slot, i) => {
    // 'direct' is the slot every classifier_emitted query maps to
    // (QUERY_SLOT_OF_SOURCE) — the fixed three carry no redundancy.
    if (slot !== 'direct') return null
    const hits = hitsByQuery[i]
    if (hits === undefined || hits.length === 0) return null
    const topK = [...hits].sort((a, b) => a[1] - b[1]).slice(0, REDUNDANCY_K)
    let matched = 0
    for (const [id] of topK) if (floor.seatedIds.has(id)) matched += 1
    return { ratio: matched / topK.length, k: topK.length }
  })
  partial.queryRedundancy = queryRedundancy

  partial.stage = 'rank_chapters'
  const rankTypeInput = {
    params: RANKER_DEFAULTS,
    querySlots: queries.slots,
    chapterRanges: chapterRanges.ranges,
    countTokens,
  }

  let rankStartedAt = performance.now()
  // Ahead of every rankPerType call, inside the rank span (see RetrievalTimings).
  // Needs no vectors — which is why a keyword hit can seat a row the KNN missed.
  const injections = buildKeywordInjections({
    settings: params.keywordRetrieval,
    entities: sourceRows.entities,
    lore: sourceRows.lore,
    floorIds: floor.seatedIds,
    recentProse: params.recentProse,
    disabledPlaceIds,
    entityViews: floor.views,
    scanText: params.scanText,
    budgets: params.budgets,
    params: RANKER_DEFAULTS,
    countTokens,
  })
  partial.keywordInjections = RETRIEVAL_TYPES.flatMap((type) => injections[type])
  const chapters = rankPerType(pools.chapters, 'chapters', params.budgets.chapters, {
    ...rankTypeInput,
    keywordInjected: injections.chapters,
  })
  let rankMs = performance.now() - rankStartedAt
  partial.bundles.chapters = chapters

  partial.stage = 'happenings_pool'
  // Chapter membership has to reach pool CONSTRUCTION, not only scoring
  // (retrieval.md → Chapter-match boost on happenings). A happening outside the
  // KNN cut for every live query is never scored, so a boost applied
  // afterwards can reorder the admitted set but never admit the scattered rows
  // the mechanism exists to rescue — and low own-similarity is exactly their
  // profile. Seating is still earned: these join the pool, they do not bypass
  // the POV-awareness filter, the stale filter, or budget fill.
  const boostedEntryIds = new Set<string>()
  for (const chapter of chapters.selected) {
    for (const entryId of chapterRanges.ranges.get(chapter.id) ?? []) boostedEntryIds.add(entryId)
  }
  const happeningsStartedAt = performance.now()
  pools.happenings = await buildHappeningsPool(
    deps,
    params,
    { ...poolCtx, kind: 'happening' },
    boostedEntryIds,
  )
  knnMs += performance.now() - happeningsStartedAt

  partial.stage = 'rank_all'
  rankStartedAt = performance.now()
  const bundles = rankAll(
    {
      pools,
      budgets: params.budgets,
      keywordInjected: injections,
      ...rankTypeInput,
    },
    chapters,
  )
  rankMs += performance.now() - rankStartedAt
  // partial.bundles must never lag the bundles the pass has produced.
  Object.assign(partial.bundles, bundles)

  const placeIds = new Set(
    sourceRows.entities.filter((e) => e.kind === 'location').map((e) => e.id),
  )

  const retrievalCounts = new Map(awareness.map((a) => [a.id, a.retrievalCount]))

  return {
    ok: true,
    floor,
    bundles,
    queries,
    keywordInjections: partial.keywordInjections,
    queryRedundancy,
    staleCounts: staleCountsOf(sourceRows, happeningsStale),
    injectedAwareness: bundles.happenings.selected
      .filter(isHappeningCandidate)
      .flatMap((c) => [...c.awarenessIds])
      .flatMap((id) => {
        const retrievalCount = retrievalCounts.get(id)
        // Unreachable: every id here came from a row in `awareness`. Dropping an
        // unknown one beats bumping from a guessed prior, which would write a
        // wrong count that no later pass can tell from a real one.
        return retrievalCount === undefined ? [] : [{ id, retrievalCount }]
      }),
    selectedLocationIds: bundles.entities.selected
      .filter((c) => placeIds.has(c.id))
      .map((c) => c.id),
    timings: { totalMs: performance.now() - startedAt, syncMs, embedMs, knnMs, rankMs },
  }
}

/**
 * runSyncStage short-circuits before it ever reaches the embedder on a turn that
 * dirtied nothing, so this is where a dead provider first surfaces — it has to
 * fail the same typed, blocking way (model-management.md → Failure surfaces).
 */
async function embedQueries(
  deps: RetrievalDeps,
  params: RetrievalParams,
  texts: string[],
): Promise<
  | { ok: true; vectors: readonly Float32Array[] }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; failure: RetrievalFailure }
> {
  // A zero-input embed request is provider-dependent, so it is skipped outright.
  if (texts.length === 0) return { ok: true, vectors: [] }

  let embedded: { vectors: Float32Array[]; dim: number }
  try {
    embedded = await deps.embedTexts(texts, deps.abortSignal)
  } catch (error) {
    // The same rule the sync stage above follows: a user stop is not an embedder
    // fault, and routing it to `failure` would offer Switch embedder as its fix.
    if (error instanceof EmbedderCancelledError) return { ok: false, cancelled: true }
    return { ok: false, failure: { ...classifyEmbedderFailure(error), staleCount: null } }
  }

  // distributeQueryVectors fills the present slots positionally, so a short
  // result silently records a later query's vector under an earlier slot —
  // truthfully, as far as `sims` can tell. lib/embedder's embedTexts already
  // rejects a count mismatch, but RetrievalDeps.embedTexts is a structural
  // type: this states the contract the layer depends on rather than inheriting
  // it from whichever function happens to be bound.
  if (embedded.vectors.length !== texts.length) {
    return {
      ok: false,
      failure: {
        reason: 'call',
        detail: `query embed served ${embedded.vectors.length} of the ${texts.length} query vectors it was asked for`,
        staleCount: null,
      },
    }
  }

  // A provider may serve a dim other than the one requested (lib/embedder →
  // embedTexts): the sync wrote the served family while the KNN below reads
  // params.dim, and vec0 rejects the mismatched blob with an opaque error.
  if (embedded.dim !== params.dim) {
    return {
      ok: false,
      failure: {
        reason: 'call',
        detail: `query embed served dim ${embedded.dim}, but this pass reads the dim-${params.dim} vec0 family`,
        staleCount: null,
      },
    }
  }
  return { ok: true, vectors: embedded.vectors }
}

type PoolCtx = {
  kind: VecTargetKind
  existingVecTables: ReadonlySet<string>
  queryVectors: readonly (Float32Array | null)[]
  index: EntityNameIndex
  floor: StructuralFloor
  sourceRows: SourceRows
  /** Pool-scoped, unlike sourceRows: see loadHappeningRows. Empty for other kinds. */
  happenings: readonly LoadedHappeningRow[]
  awareness: readonly AwarenessRow[]
  chapterAges: ChapterAgeIndex
  /** Each character's lastSeenAt by id, from the store: source rows carry no state. */
  lastSeenAtByCharacter: ReadonlyMap<string, CharacterState['lastSeenAt']>
  recentProse: string
  disabledPlaceIds: ReadonlySet<string>
  scanText: string
}

/**
 * Vectors for admitted ids the KNN passes did not return. Absent ids are dropped
 * rather than defaulted: a row with no vector in this family was never embedded
 * under this model, and a zero vector would score as a real candidate.
 */
async function loadAdmittedVectors(
  deps: RetrievalDeps,
  params: RetrievalParams,
  kind: VecTargetKind,
  ids: readonly string[],
  into: Map<string, Float32Array>,
): Promise<void> {
  // Chunked only for the bind limit, never narrower: vectorsByIdQuery scans the whole
  // branch partition either way (see its docblock), so a second chunk is another full scan.
  const results = await Promise.all(
    chunked(ids).map((chunk) => {
      const query = vectorsByIdQuery(kind, params.dim, {
        branchId: params.branchId,
        modelId: params.modelId,
        ids: chunk,
      })
      return deps.queryAll(query.sql, query.params)
    }),
  )
  for (const rows of results) {
    for (const row of rows) {
      const id = String(row[0])
      if (!into.has(id)) into.set(id, decodeVector(row[1]))
    }
  }
}

type KnnResult = {
  ids: Set<string>
  vectorById: Map<string, Float32Array>
  /** Per query, in slot order — the pre-filter matches the redundancy metric cuts
   *  into its top-K. `[]` for a slot that produced no vector. */
  perQueryHits: readonly (readonly KnnHit[])[]
}

/** Null when the dim family does not exist yet — a cold start, not a fault. */
async function runKnn(
  deps: RetrievalDeps,
  params: RetrievalParams,
  ctx: PoolCtx,
): Promise<KnnResult | null> {
  if (!ctx.existingVecTables.has(vecTableName(ctx.kind, params.dim))) return null

  // Every query vector is in hand before the first round trip and the passes
  // share no state, so they issue together. Decoding stays out of the parallel
  // arm: merging in query order keeps first-seen vector ownership deterministic.
  const rowsPerQuery = await Promise.all(
    ctx.queryVectors.map(async (vector) => {
      if (vector === null) return null
      const query = knnQuery(ctx.kind, params.dim, {
        branchId: params.branchId,
        modelId: params.modelId,
        k: KNN_K,
        vector: new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength),
      })
      return deps.queryAll(query.sql, query.params)
    }),
  )

  const vectorById = new Map<string, Float32Array>()
  const perQuery: KnnHit[][] = rowsPerQuery.map((rows) =>
    rows === null
      ? []
      : rows.map((row) => {
          const id = String(row[0])
          // vec0 returns each row's embedding on the match row, so the union below
          // needs no second fetch by id.
          if (!vectorById.has(id)) vectorById.set(id, decodeVector(row[2]))
          return [id, Number(row[1])] as const
        }),
  )

  return {
    ids: poolIdsFromKnn(perQuery),
    vectorById,
    perQueryHits: perQuery,
  }
}

type BuiltPool = { candidates: Candidate[]; perQueryHits: readonly (readonly KnnHit[])[] }

async function buildPool(
  deps: RetrievalDeps,
  params: RetrievalParams,
  ctx: PoolCtx,
): Promise<BuiltPool> {
  const knn = await runKnn(deps, params, ctx)
  // One empty entry per query, not an empty outer array: consumers read `perQueryHits[i]`
  // positionally, and length-0 is the only shape that breaks that alignment.
  if (knn === null) return { candidates: [], perQueryHits: ctx.queryVectors.map(() => []) }
  const candidates = knn.ids.size === 0 ? [] : assembleCandidates(ctx, knn.ids, knn.vectorById)
  return { candidates, perQueryHits: knn.perQueryHits }
}

/**
 * Happenings take their own path for two reasons that share one query: their
 * source rows load by pool rather than by branch (thousands of rows otherwise
 * cross IPC to be discarded), and chapter-range membership admits rows the KNN
 * never ranked (retrieval.md → Chapter-match boost on happenings).
 */
async function buildHappeningsPool(
  deps: RetrievalDeps,
  params: RetrievalParams,
  ctx: PoolCtx,
  boostedEntryIds: ReadonlySet<string>,
): Promise<Candidate[]> {
  const knn = await runKnn(deps, params, ctx)
  // No dim family means nothing was ever embedded here, so a chapter range has
  // no vectors to offer either.
  if (knn === null) return []

  const rows = await loadHappeningRows(deps.queryAll, params.branchId, {
    ids: [...knn.ids],
    entryIds: [...boostedEntryIds],
  })
  if (rows.length === 0) return []

  // The query returned the union, so admission falls out of it rather than
  // needing its own membership pass.
  const admitted = rows.filter((r) => !knn.ids.has(r.id)).map((r) => r.id)
  if (admitted.length > 0)
    await loadAdmittedVectors(deps, params, ctx.kind, admitted, knn.vectorById)

  // An admitted id with no vector was never embedded under this model; keeping
  // it would break vectorFor's invariant.
  const ids = new Set(knn.ids)
  for (const id of admitted) if (knn.vectorById.has(id)) ids.add(id)
  return ids.size === 0 ? [] : assembleCandidates({ ...ctx, happenings: rows }, ids, knn.vectorById)
}

const fresh = <T extends Stale>(rows: readonly T[]): T[] => rows.filter((r) => !r.embeddingStale)

/** The one place KNN ids, vectors, source rows and pool predicates meet. */
function assembleCandidates(
  ctx: PoolCtx,
  wanted: ReadonlySet<string>,
  vectorById: ReadonlyMap<string, Float32Array>,
): Candidate[] {
  const { index, floor, sourceRows, awareness, queryVectors, chapterAges } = ctx

  const sim = (vector: Float32Array, query: Float32Array | null): number | null =>
    query === null ? null : cosine(vector, query)
  const simsFor = (vector: Float32Array): readonly (number | null)[] =>
    queryVectors.map((query) => sim(vector, query))

  // kw = keyword_boost(c, scan_text) (retrieval.md → Pseudocode): candidate surface
  // vs scan text, NOT `queries` — the reverse matches every row's own indexed terms.
  const kwHits = (surface: readonly string[]): string[] =>
    matchTerms(ctx.scanText, surface.map(normalizeTerm))

  const inPool = <T extends { id: string }>(rows: readonly T[]): T[] =>
    rows.filter((r) => wanted.has(r.id))

  // Invariant, not a runtime case: every id here came from a KNN row that
  // carried its own vector.
  const vectorFor = (id: string): Float32Array => {
    const vector = vectorById.get(id)
    if (vector === undefined)
      throw new VectorInvariantError(`runRetrieval: KNN hit ${id} carried no vector`)
    return vector
  }

  // Stale rows keep their old vector in vec0 and stay reachable by KNN, so
  // each pool below drops them; everything that survives is fresh.
  const embeddingStale = false

  switch (ctx.kind) {
    case 'entity': {
      const pool = filterEntityPool(fresh(sourceRows.entities), {
        floorIds: floor.seatedIds,
        recentProse: ctx.recentProse,
        disabledPlaceIds: ctx.disabledPlaceIds,
      })
      return inPool(pool).map((r) => {
        const vector = vectorFor(r.id)
        const entity = measuredEntity(r, floor.views)
        return {
          embeddingStale,
          kind: 'entity' as const,
          id: r.id,
          displayName: r.name,
          renderedText: entityRenderedText(entity),
          entity,
          sims: simsFor(vector),
          vector,
          chaptersOld: characterChaptersOld(ctx.lastSeenAtByCharacter.get(r.id), chapterAges),
          pinSignal: 0,
          keywordHits: kwHits([r.name, ...r.keywords]),
        }
      })
    }

    case 'lore': {
      const pool = filterLorePool(fresh(sourceRows.lore), floor.seatedIds)
      return inPool(pool).map((r) => {
        const vector = vectorFor(r.id)
        return {
          embeddingStale,
          kind: 'lore' as const,
          id: r.id,
          displayName: r.title,
          renderedText: loreRenderedText(r),
          sims: simsFor(vector),
          vector,
          chaptersOld: 0,
          pinSignal: r.priority / 100,
          keywordHits: kwHits(r.keywords),
        }
      })
    }

    case 'happening': {
      const nameOf = new Map(sourceRows.entities.map((e) => [e.id, e.name]))
      const byHappening = new Map<string, AwarenessRow[]>()
      for (const a of awareness) {
        const bucket = byHappening.get(a.happeningId)
        if (bucket) bucket.push(a)
        else byHappening.set(a.happeningId, [a])
      }
      // `awareness` is already the in-scene POV union (retrieval.md →
      // POV-awareness scope), so membership here IS the POV filter; common
      // knowledge bypasses the graph outright.
      const pool = fresh(ctx.happenings).filter((r) => r.commonKnowledge || byHappening.has(r.id))
      return inPool(pool).map((r) => {
        const vector = vectorFor(r.id)
        const rows = byHappening.get(r.id) ?? []
        // Common knowledge has no decay_resistance signal or age (retrieval.md → Why on awareness
        // only), yet the schema allows awareness rows on it: the zeros hinge on the flag.
        const aged = r.commonKnowledge
          ? { chaptersOld: 0, pinSignal: 0 }
          : happeningAge(rows, r.occurredAtEntryId, chapterAges)
        return {
          embeddingStale,
          kind: 'happening' as const,
          id: r.id,
          displayName: r.title,
          renderedText: lines(
            r.title,
            r.description,
            happeningKnowersLine(r.commonKnowledge, rows, nameOf),
          ),
          sims: simsFor(vector),
          vector,
          commonKnowledge: r.commonKnowledge,
          ...aged,
          occurredAtEntryId: r.occurredAtEntryId,
          awarenessIds: rows.map((a) => a.id),
          // Awareness `source` strings are freeform descriptors, not term lists,
          // so the surface is the entity names they name verbatim — computed
          // per candidate over its own sources, never as a corpus index (up to
          // ~60k rows at 60 chapters, per retrieval.md → Scale assumptions).
          keywordHits: kwHits(
            matchTerms(rows.map((a) => a.source ?? '').join(' '), index.entityNames),
          ),
        }
      })
    }

    case 'thread': {
      const pool = filterThreadPool(fresh(sourceRows.threads), floor.seatedIds)
      return inPool(pool).map((r) => {
        const vector = vectorFor(r.id)
        return {
          embeddingStale,
          kind: 'thread' as const,
          id: r.id,
          displayName: r.title,
          // Status is content, not decoration: the pool is pending / resolved /
          // failed, and "resolved means done, failed is distinct" (data-model.md
          // → threads) is exactly what a lone title loses. In renderedText so
          // the ranker charges the budget for it.
          renderedText: lines(`${r.title} (${r.status})`, r.description),
          sims: simsFor(vector),
          vector,
          chaptersOld: threadChaptersOld(r, chapterAges),
          pinSignal: 0,
          keywordHits: [],
          status: r.status,
        }
      })
    }

    case 'chapter': {
      // Every chapters row is closed by construction, so there is no status
      // predicate to apply.
      return inPool(fresh(sourceRows.chapters)).map((r) => {
        const vector = vectorFor(r.id)
        return {
          embeddingStale,
          kind: 'chapter' as const,
          id: r.id,
          displayName: r.title,
          // The title is here rather than on a `##` line in the macro because
          // only renderedText is measured; a variable-length string outside it
          // overruns the type budget by its own length times the row count.
          renderedText: lines(r.title, r.summary, r.theme),
          sims: simsFor(vector),
          vector,
          chaptersOld: 0,
          pinSignal: 0,
          keywordHits: kwHits(r.keywords),
          chapterNumber: r.sequenceNumber,
        }
      })
    }
  }
}
