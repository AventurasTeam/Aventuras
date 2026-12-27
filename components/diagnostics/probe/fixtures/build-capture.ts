import {
  emptyEntityState,
  RETRIEVAL_STAGES,
  STORY_SETTINGS_DEFAULTS,
  THREAD_STATUSES,
  type CaptureFailureReason,
  type CaptureFailureStage,
  type Entity,
  type ProbeCapturePayload,
  type RetrievalStage,
  type StructuralFloorSource,
  type ThreadStatus,
} from '@/lib/db'
import {
  buildCapturePayload,
  buildCaptureSummary,
  compressPayload,
  decodeCapture,
  type CaptureOutcome,
  type StoredCapture,
} from '@/lib/probe'
import {
  buildKeywordInjections,
  buildQueryStack,
  buildStructuralFloor,
  countTokens,
  entityRenderedText,
  lines,
  loreRenderedText,
  matchTerms,
  measuredEntity,
  normalizeTerm,
  rankAll,
  RANKER_DEFAULTS,
  REDUNDANCY_K,
  RETRIEVAL_TYPES,
  type Candidate,
  type KeywordInjections,
  type QueryStack,
  type RankerParams,
  type RetrievalSuccess,
  type RetrievalType,
  type StructuralFloor,
} from '@/lib/retrieval'
import { ENTITY_STATUSES } from '@/lib/world'

export type FixtureRow = {
  id: string
  name: string
  /** One per stored query, absent slots included; null where the query has no vector. */
  sims: readonly (number | null)[]
  chaptersOld?: number
  pinSignal?: number
  text?: string
  keywordHit?: boolean
  /** Unit length, and as long as `dimension`. Without one a row gets a direction of its own. */
  vector?: readonly number[]
  entityKind?: Entity['kind']
  status?: Entity['status'] | ThreadStatus
  chapterNumber?: number
  commonKnowledge?: boolean
  /** A happening inside a chapter that must be seated for the boost to apply. */
  occurredInChapter?: string
}

export type CaptureBuildOptions = {
  mode?: 'light' | 'deep'
  dimension?: number
  seed?: number
  /** Rows to generate per type, beside the explicit ones. */
  pools?: Partial<Record<RetrievalType, number>>
  rows?: Partial<Record<RetrievalType, readonly FixtureRow[]>>
  queries?: {
    digest?: boolean
    summary?: boolean
    emitted?: readonly { text?: string; redundancy?: number | null; redundancyK?: number | null }[]
  }
  keyword?: {
    mode: 'boost' | 'inject'
    cascade?: boolean
    cascadeMaxDepth?: number
    budgetShare?: number
    matches?: readonly {
      type: 'entities' | 'lore'
      id: string
      name: string
      terms: readonly string[]
      priority: number
      text?: string
      /** Adds a pool row for the match, unless `rows` describes one with its id. */
      alsoInPool?: boolean
    }[]
  }
  floor?: readonly ({ name: string; text?: string } & (
    | { source: Exclude<StructuralFloorSource, 'always'> }
    /** `always` rows are entities, lore or threads; `target_kind` tells them apart. */
    | { source: 'always'; kind: 'entity' | 'lore' | 'thread' }
  ))[]
  budgets?: Partial<Record<RetrievalType, number>>
  ranker?: Partial<RankerParams>
  buffer?: Partial<{
    fullChapterInBuffer: boolean
    partialChapterBuffer: number
    protectedBuffer: number
  }>
  promptBuffer?: string
  scanText?: string
  userAction?: string | null
  failure?: {
    stage: CaptureFailureStage
    reason: CaptureFailureReason
    detail: string
    /** `rank_all` only: whether `rankAll` had finished when the fault came. */
    afterRanking?: boolean
  }
  /** Runs last, before the freeze: for values no writer produces. */
  patch?: (payload: ProbeCapturePayload) => ProbeCapturePayload
}

type KeywordMatch = NonNullable<NonNullable<CaptureBuildOptions['keyword']>['matches']>[number]
type FloorRow = NonNullable<CaptureBuildOptions['floor']>[number]
type Failure = NonNullable<CaptureBuildOptions['failure']>
type Budgets = Record<RetrievalType, number>

/** 1,070 rows; the ranker's cap of 200 keeps 200, 200, 200, 120 and 60 of them. */
export const TIMING_MIX: Readonly<Record<RetrievalType, number>> = {
  entities: 297,
  lore: 297,
  happenings: 296,
  threads: 120,
  chapters: 60,
}

const BRANCH_ID = 'br_main'
const ACTION = 'Aria opens the locked drawer and asks Kael what he promised Linde.'
const LAST_REPLY = 'Kael sets the lamp down and says nothing for a long while.'
const LAST_SUMMARY = 'Aria found the diary open to page seven and hid it from Kael.'
const ERA = 'The long winter'
const EMITTED_TEXTS = [
  'What did Kael promise Linde?',
  'Who else has a key to the drawer?',
  'Where was the diary kept before?',
]

const perType = <T>(value: (type: RetrievalType) => T): Record<RetrievalType, T> => ({
  entities: value('entities'),
  lore: value('lore'),
  happenings: value('happenings'),
  threads: value('threads'),
  chapters: value('chapters'),
})

const matchesOf = (options: CaptureBuildOptions): readonly KeywordMatch[] =>
  options.keyword?.matches ?? []

const textOf = ({ name, text }: { name: string; text?: string }): string =>
  text ?? `${name} comes up again in the harbour town.`

// A copy down to its records: the payload keeps the ranker by reference, so freezing it would
// freeze RANKER_DEFAULTS for the process.
const rankerParamsOf = (over: Partial<RankerParams> = {}): RankerParams => ({
  ...RANKER_DEFAULTS,
  ...over,
  weights: { ...RANKER_DEFAULTS.weights, ...over.weights },
  lambda: { ...RANKER_DEFAULTS.lambda, ...over.lambda },
  pinBoost: { ...RANKER_DEFAULTS.pinBoost, ...over.pinBoost },
  typeOverhead: { ...RANKER_DEFAULTS.typeOverhead, ...over.typeOverhead },
})

function settingsOf({ buffer, keyword }: CaptureBuildOptions, retrievalBudgets: Budgets) {
  const { fullChapterInBuffer, partialChapterBuffer, protectedBuffer, keywordRetrieval } =
    STORY_SETTINGS_DEFAULTS
  return {
    retrievalBudgets,
    fullChapterInBuffer,
    partialChapterBuffer,
    protectedBuffer,
    ...buffer,
    keywordRetrieval: {
      mode: keyword?.mode ?? keywordRetrieval.mode,
      budgetShare: keyword?.budgetShare ?? keywordRetrieval.budgetShare,
      scanEntries: keywordRetrieval.scanEntries,
      cascade: keyword?.cascade ?? keywordRetrieval.cascade,
      cascadeMaxDepth: keyword?.cascadeMaxDepth ?? keywordRetrieval.cascadeMaxDepth,
    },
  }
}

function scanTextOf(options: CaptureBuildOptions, action: string | null): string {
  if (options.scanText !== undefined) return options.scanText
  const terms = matchesOf(options).flatMap((match) => match.terms)
  const spoken = terms.length === 0 ? '' : ` They spoke of ${terms.join(', ')}.`
  return `${action ?? ''}\n${LAST_REPLY}${spoken}`
}

const entityRow = (
  row: { id: string; name: string; text?: string },
  kind: Entity['kind'],
  over: Partial<Entity> = {},
): Entity => ({
  id: row.id,
  branchId: BRANCH_ID,
  kind,
  name: row.name,
  description: row.text ?? null,
  status: 'active',
  retiredReason: null,
  injectionMode: 'auto',
  nameCollisionFlag: 0,
  nameCollisionPartnerId: null,
  nameCollisionReason: null,
  state: emptyEntityState(kind),
  tags: [],
  keywords: [],
  priority: 0,
  embeddingStale: 0,
  isLead: 0,
  createdAt: 0,
  updatedAt: 0,
  ...over,
})

function floorOf(rows: readonly FloorRow[]): StructuralFloor {
  const placed = rows.map((row, i) => ({ ...row, id: `floor_${i}` }))
  const from = (source: StructuralFloorSource) => placed.filter((row) => row.source === source)
  const pinned = (kind: 'entity' | 'lore' | 'thread') =>
    placed.filter((row) => row.source === 'always' && row.kind === kind)
  const scene = from('scene_entity')
  const factions = from('scene_faction')
  const held = from('held_item')
  const location = from('current_location').at(0)
  const entities = [
    ...scene.map((row, i) =>
      entityRow(row, 'character', {
        state: {
          ...emptyEntityState('character'),
          faction_id: factions.at(i)?.id ?? null,
          inventory: i === 0 ? held.map((item) => item.id) : [],
        },
      }),
    ),
    ...from('current_location').map((row) => entityRow(row, 'location')),
    ...factions.map((row) => entityRow(row, 'faction')),
    ...held.map((row) => entityRow(row, 'item')),
    ...from('loose_item').map((row) =>
      entityRow(row, 'item', {
        state: { ...emptyEntityState('item'), at_location_id: location?.id ?? null },
      }),
    ),
    ...pinned('entity').map((row) => entityRow(row, 'character', { injectionMode: 'always' })),
  ]
  const floor = buildStructuralFloor({
    entities,
    storeEntities: entities,
    lore: pinned('lore').map((row) => ({
      id: row.id,
      title: row.name,
      body: row.text ?? null,
      injectionMode: 'always' as const,
      priority: 0,
    })),
    threads: [
      ...from('active_thread').map((row) => ({
        id: row.id,
        status: 'active' as const,
        injectionMode: 'auto' as const,
        title: row.name,
        description: row.text ?? null,
      })),
      ...pinned('thread').map((row) => ({
        id: row.id,
        status: 'pending' as const,
        injectionMode: 'always' as const,
        title: row.name,
        description: row.text ?? null,
      })),
    ],
    sceneEntityIds: scene.map((row) => row.id),
    currentLocationId: location?.id ?? null,
    disabledPlaceIds: new Set(),
  })
  if (floor.seatedIds.size !== rows.length)
    throw new Error(
      'fixture floor: an item or a faction has no scene entity or location to hang on',
    )
  return floor
}

function stackOf(
  options: CaptureBuildOptions,
  floor: StructuralFloor,
  action: string | null,
): QueryStack {
  const queries: NonNullable<CaptureBuildOptions['queries']> = options.queries ?? {}
  const { digest = true, summary = true, emitted = [] } = queries
  const stack = buildQueryStack({
    userAction: action ?? '',
    sceneEntityNames: digest ? floor.sceneEntities.map((entity) => entity.name) : [],
    currentLocationName: digest ? (floor.currentLocation?.name ?? null) : null,
    activeThreadTitles: digest ? floor.activeThreads.map((thread) => thread.title) : [],
    eraName: digest ? ERA : null,
    piggybackSummary: summary ? LAST_SUMMARY : null,
    emittedQueries: emitted.map((query, i) => query.text ?? EMITTED_TEXTS[i]),
  })
  if (stack.specs.length !== 3 + emitted.length)
    throw new Error('fixture queries: at most three emitted ones, each with a text of its own')
  return stack
}

const redundancyOf = (options: CaptureBuildOptions): RetrievalSuccess['queryRedundancy'] => [
  null,
  null,
  null,
  ...(options.queries?.emitted ?? []).map(({ redundancy = null, redundancyK = REDUNDANCY_K }) =>
    redundancy === null || redundancyK === null ? null : { ratio: redundancy, k: redundancyK },
  ),
]

// mulberry32: seeded, so a fixture is the same on every run and engine.
function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), state | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }
}

function unitVector(random: () => number, dimension: number): Float32Array {
  const parts = Array.from({ length: dimension }, () => random() * 2 - 1)
  const norm = Math.sqrt(parts.reduce((sum, part) => sum + part * part, 0))
  return Float32Array.from(parts, (part) => part / norm)
}

// One direction per explicit row, so diversity takes nothing off any of them.
function explicitVector(row: FixtureRow, i: number, dimension: number): Float32Array {
  if (row.vector !== undefined) {
    if (row.vector.length !== dimension)
      throw new Error(`fixture row ${row.id}: its vector isn't ${dimension} long`)
    return Float32Array.from(row.vector)
  }
  if (i >= dimension)
    throw new Error(`fixture row ${row.id}: no one-hot vector is left at dimension ${dimension}`)
  const vector = new Float32Array(dimension)
  vector[i] = 1
  return vector
}

const GENERATED = {
  entities: { prefix: 'en', name: 'Townsperson' },
  lore: { prefix: 'lo', name: 'Archive note' },
  happenings: { prefix: 'hp', name: 'Harbour event' },
  threads: { prefix: 'th', name: 'Loose end' },
  chapters: { prefix: 'ch', name: 'Chapter' },
} as const satisfies Record<RetrievalType, { prefix: string; name: string }>
const ENTITY_KINDS = ['character', 'location', 'item', 'faction'] as const
// An active thread is always sent, so none reaches a pool.
const POOLED_THREAD_STATUSES = ['pending', 'resolved', 'failed'] as const
const PROSE =
  'gate keep hill market lantern rain ledger scar coin oath river tower ash bell rope salt'.split(
    ' ',
  )

function generatedRow(
  type: RetrievalType,
  i: number,
  random: () => number,
  presence: readonly boolean[],
): FixtureRow {
  // Unrelated vectors would score under the minimum and seat nothing, so the similarities are set:
  // spread over the 0.15 minimum, and under the bypass's 0.85.
  const similarity = 0.15 + 0.65 * random()
  const words = 12 + Math.floor(random() * 18)
  const row = {
    id: `${GENERATED[type].prefix}_gen_${i}`,
    name: `${GENERATED[type].name} ${i + 1}`,
    sims: presence.map((live) => (live ? similarity + (random() - 0.5) * 0.1 : null)),
    text: Array.from({ length: words }, () => PROSE[Math.floor(random() * PROSE.length)]).join(' '),
  }
  const chaptersOld = Math.floor(random() * 6)
  const pinSignal = Math.floor(random() * 100) / 100
  switch (type) {
    case 'entities': {
      const entityKind = ENTITY_KINDS[i % ENTITY_KINDS.length]
      return {
        ...row,
        entityKind,
        status: i % 3 === 0 ? 'staged' : 'active',
        // Age is measured for characters only (retrieval.md → Scoring function).
        chaptersOld: entityKind === 'character' ? chaptersOld : 0,
      }
    }
    case 'lore':
      return { ...row, pinSignal }
    case 'happenings':
      return { ...row, chaptersOld, pinSignal, commonKnowledge: i % 25 === 24 }
    case 'threads': {
      const status = POOLED_THREAD_STATUSES[i % POOLED_THREAD_STATUSES.length]
      // Reopening keeps the old end, so a pending thread has no age (retrieval.md → Scoring function).
      return { ...row, status, chaptersOld: status === 'pending' ? 0 : chaptersOld }
    }
    case 'chapters':
      return { ...row, chapterNumber: i + 1 }
  }
}

function explicitRowsOf(
  options: CaptureBuildOptions,
  type: RetrievalType,
  presence: readonly boolean[],
  scanText: string,
): FixtureRow[] {
  const named = options.rows?.[type] ?? []
  const matches = matchesOf(options).filter((match) => match.type === type)
  const pooled = matches
    .filter((match) => match.alsoInPool && !named.some((row) => row.id === match.id))
    .map(
      (match): FixtureRow => ({
        id: match.id,
        name: match.name,
        text: match.text,
        sims: presence.map((live) => (live ? 0.5 : null)),
        pinSignal: type === 'lore' ? match.priority / 100 : 0,
      }),
    )
  // The boost reads the scan text alone, so a match only a cascade reaches has none.
  const matched = new Set(
    matches
      .filter(({ name, terms }) => {
        const surface = type === 'entities' ? [name, ...terms] : terms
        return matchTerms(scanText, surface.map(normalizeTerm)).length > 0
      })
      .map((match) => match.id),
  )
  const rows = [...named, ...pooled].map((row) =>
    matched.has(row.id) ? { ...row, keywordHit: true } : row,
  )
  for (const row of rows) {
    const scored = row.sims.findIndex((sim, i) => sim !== null && !presence[i])
    if (scored !== -1)
      throw new Error(`fixture row ${row.id} scores query ${scored}, which has no text`)
  }
  // `inject` lists a match whatever its pool; under `boost` its pool row is all it can change.
  if (options.keyword?.mode === 'boost')
    for (const { id } of matches) {
      if (!matched.has(id)) throw new Error(`fixture keyword match ${id} was never matched`)
      if (!rows.some((row) => row.id === id))
        throw new Error(`fixture keyword match ${id} is in no pool to be boosted`)
    }
  return rows
}

function statusOf<T extends string>(row: FixtureRow, statuses: readonly T[], fallback: T): T {
  const status = statuses.find((candidate) => candidate === (row.status ?? fallback))
  if (status === undefined)
    throw new Error(`fixture row ${row.id}: ${row.status} is not one of ${statuses.join(', ')}`)
  return status
}

const entryInside = (chapterId: string): string => `entry_in_${chapterId}`

function candidateOf(
  type: RetrievalType,
  row: FixtureRow,
  vector: Float32Array,
  floor: StructuralFloor,
): Candidate {
  const text = textOf(row)
  const base = {
    id: row.id,
    displayName: row.name,
    sims: row.sims,
    vector,
    chaptersOld: row.chaptersOld ?? 0,
    pinSignal: row.pinSignal ?? 0,
    keywordHits: row.keywordHit ? [normalizeTerm(row.name)] : [],
    embeddingStale: false,
  }
  switch (type) {
    case 'entities': {
      const entity = measuredEntity(
        {
          id: row.id,
          kind: row.entityKind ?? 'character',
          status: statusOf(row, ENTITY_STATUSES, 'active'),
          name: row.name,
          description: text,
        },
        floor.views,
      )
      return { ...base, kind: 'entity', renderedText: entityRenderedText(entity), entity }
    }
    case 'lore':
      return {
        ...base,
        kind: 'lore',
        renderedText: loreRenderedText({ title: row.name, body: text }),
      }
    case 'happenings': {
      const commonKnowledge = row.commonKnowledge ?? false
      return {
        ...base,
        // As the pass builds one: common knowledge has no age and no pin.
        ...(commonKnowledge ? { chaptersOld: 0, pinSignal: 0 } : {}),
        kind: 'happening',
        renderedText: lines(
          row.name,
          text,
          commonKnowledge ? 'Common knowledge' : 'Known to: Kael',
        ),
        commonKnowledge,
        occurredAtEntryId:
          row.occurredInChapter === undefined ? 'entry_open' : entryInside(row.occurredInChapter),
        awarenessIds: [],
      }
    }
    case 'threads': {
      const status = statusOf(row, THREAD_STATUSES, 'pending')
      return {
        ...base,
        kind: 'thread',
        renderedText: lines(`${row.name} (${status})`, text),
        status,
      }
    }
    case 'chapters':
      return {
        ...base,
        kind: 'chapter',
        renderedText: lines(row.name, text),
        chapterNumber: row.chapterNumber ?? 1,
      }
  }
}

function poolsOf(
  options: CaptureBuildOptions,
  presence: readonly boolean[],
  floor: StructuralFloor,
  scanText: string,
): Record<RetrievalType, Candidate[]> {
  const { dimension = 8, seed = 1 } = options
  return perType((type) => {
    // A stream per type, so one pool's size doesn't change another pool's rows.
    const random = seededRandom(seed * 100 + RETRIEVAL_TYPES.indexOf(type))
    return [
      ...explicitRowsOf(options, type, presence, scanText).map((row, i) =>
        candidateOf(type, row, explicitVector(row, i, dimension), floor),
      ),
      ...Array.from({ length: options.pools?.[type] ?? 0 }, (_, i) =>
        candidateOf(
          type,
          generatedRow(type, i, random, presence),
          unitVector(random, dimension),
          floor,
        ),
      ),
    ]
  })
}

function injectionsOf(
  options: CaptureBuildOptions,
  settings: ReturnType<typeof settingsOf>,
  params: RankerParams,
  floor: StructuralFloor,
  scanText: string,
): KeywordInjections {
  const matches = matchesOf(options)
  const injections = buildKeywordInjections({
    settings: settings.keywordRetrieval,
    entities: matches
      .filter((match) => match.type === 'entities')
      .map((match) => ({
        id: match.id,
        kind: 'character' as const,
        status: 'active' as const,
        injectionMode: 'auto' as const,
        name: match.name,
        description: textOf(match),
        keywords: match.terms,
        priority: match.priority,
      })),
    lore: matches
      .filter((match) => match.type === 'lore')
      .map((match) => ({
        id: match.id,
        title: match.name,
        body: textOf(match),
        injectionMode: 'auto' as const,
        keywords: match.terms,
        priority: match.priority,
      })),
    floorIds: floor.seatedIds,
    recentProse: '',
    disabledPlaceIds: new Set(),
    entityViews: floor.views,
    scanText,
    budgets: settings.retrievalBudgets,
    params,
    countTokens,
  })
  if (settings.keywordRetrieval.mode === 'inject') {
    const found = new Set([...injections.entities, ...injections.lore].map((i) => i.row.id))
    const missed = matches.find((match) => !found.has(match.id))
    if (missed !== undefined)
      throw new Error(`fixture keyword match ${missed.id} was never matched`)
  }
  return injections
}

function passOf(
  options: CaptureBuildOptions,
  settings: ReturnType<typeof settingsOf>,
  params: RankerParams,
  action: string | null,
  scanText: string,
): RetrievalSuccess {
  const floor = floorOf(options.floor ?? [])
  const queries = stackOf(options, floor, action)
  const injections = injectionsOf(options, settings, params, floor, scanText)
  const pools = poolsOf(options, queries.presence, floor, scanText)
  return {
    ok: true,
    floor,
    queries,
    bundles: rankAll({
      pools,
      budgets: settings.retrievalBudgets,
      params,
      querySlots: queries.slots,
      chapterRanges: new Map(
        pools.chapters.map(({ id }) => [id, new Set([entryInside(id)])] as const),
      ),
      countTokens,
      keywordInjected: injections,
    }),
    keywordInjections: RETRIEVAL_TYPES.flatMap((type) => injections[type]),
    queryRedundancy: redundancyOf(options),
    staleCounts: perType(() => 0),
    injectedAwareness: [],
    selectedLocationIds: [],
    timings: { totalMs: 0, syncMs: 0, embedMs: 0, knnMs: 0, rankMs: 0 },
  }
}

// Only closed chapters are pooled, and an age counts back from the open one.
function openChapterOf({ bundles }: RetrievalSuccess): number {
  const past = RETRIEVAL_TYPES.flatMap((type) => bundles[type].pool).map((row) =>
    Math.max(row.chaptersOld, row.kind === 'chapter' ? row.chapterNumber : 0),
  )
  return Math.max(3, ...past) + 1
}

/** What `runRetrieval`'s partial holds when the pass stops at `stage`. */
function reachedOf(
  pass: RetrievalSuccess,
  { stage, afterRanking = false }: Failure,
): Extract<CaptureOutcome, { ok: false }>['reached'] {
  if (stage === 'resolve' || stage === 'pre_read') return { stage }
  const at = RETRIEVAL_STAGES.indexOf(stage)
  const past = (other: RetrievalStage): boolean => at >= RETRIEVAL_STAGES.indexOf(other)
  const measured = past('rank_chapters')
    ? pass.queryRedundancy
    : pass.queryRedundancy.map(() => null)
  const ranked = past('happenings_pool') ? { chapters: pass.bundles.chapters } : {}
  return {
    stage,
    floor: past('floor_queries') ? pass.floor : null,
    queries: past('query_embed') ? pass.queries : null,
    queryRedundancy: past('query_embed') ? measured : [],
    keywordInjections: past('rank_chapters') ? pass.keywordInjections : [],
    bundles: stage === 'rank_all' && afterRanking ? pass.bundles : ranked,
  }
}

/** Freezes objects and arrays in place, typed arrays apart: `Object.freeze` throws on those. */
export function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return value
  for (const child of Object.values(value)) deepFreeze(child)
  Object.freeze(value)
  return value
}

/** A capture payload, deep-frozen, as `buildCapturePayload` writes one over the real ranker. */
export function buildFixtureCapture(options: CaptureBuildOptions = {}): ProbeCapturePayload {
  const { failure, mode = 'light', userAction: action = ACTION } = options
  const params = rankerParamsOf(options.ranker)
  const settings = settingsOf(options, {
    ...STORY_SETTINGS_DEFAULTS.retrievalBudgets,
    ...options.budgets,
  })
  const scanText = scanTextOf(options, action)
  const pass = passOf(options, settings, params, action, scanText)
  const embeddingModelId = STORY_SETTINGS_DEFAULTS.embedding_model_id
  // The phase reads the buffer and the scan text after it resolves the embedder.
  const unread = failure?.stage === 'resolve'
  const payload = buildCapturePayload({
    branchId: BRANCH_ID,
    targetEntryId: 'entry_46',
    actionId: 'act_5b7e4c2d-9a8e-4f2b-8c4d-5e6f3f9a2c11',
    entryNumber: 46,
    userAction: action,
    chapterNumber: openChapterOf(pass),
    // Local, so its clock reads 14:22:07 in every zone.
    capturedAt: new Date(2026, 11, 22, 14, 22, 7).getTime(),
    params,
    settings,
    promptBuffer: unread ? '' : (options.promptBuffer ?? LAST_REPLY),
    scanText: unread ? '' : scanText,
    outcome:
      failure === undefined
        ? { ok: true, mode, embeddingModelId, success: pass }
        : {
            ok: false,
            embeddingModelId: unread ? null : embeddingModelId,
            failure: { reason: failure.reason, detail: failure.detail },
            reached: reachedOf(pass, failure),
          },
  })
  return deepFreeze(options.patch === undefined ? payload : options.patch(payload))
}

/**
 * The positional row a stored capture is read as: id, branch_id, captured_at, capture_mode,
 * failure_reason, stored_size, payload, summary, action_id, target_entry_id. `decodeCapture`
 * reads the first seven.
 */
export function captureRowOf(
  payload: ProbeCapturePayload,
  over: Partial<{
    id: string
    branchId: string
    capturedAt: number
    actionId: string
    targetEntryId: string
    summary: string
    payload: Uint8Array | null
  }> = {},
): readonly unknown[] {
  const {
    id = 'pc_fixture',
    branchId = payload.branch_id,
    capturedAt = payload.captured_at,
    actionId = payload.action_id,
    targetEntryId = payload.target_entry_id,
    summary = JSON.stringify(buildCaptureSummary(payload)),
    payload: bytes = compressPayload({
      ...payload,
      branch_id: branchId,
      captured_at: capturedAt,
      action_id: actionId,
      target_entry_id: targetEntryId,
    }),
  } = over
  return [
    id,
    branchId,
    capturedAt,
    payload.capture_mode,
    payload.failure_reason,
    bytes?.byteLength ?? null,
    bytes,
    summary,
    actionId,
    targetEntryId,
  ]
}

export function storedCaptureOf(
  payload: ProbeCapturePayload,
  over?: Parameters<typeof captureRowOf>[1],
): StoredCapture {
  const stored = decodeCapture(captureRowOf(payload, over))
  return { ...stored, payload: deepFreeze(stored.payload) }
}
