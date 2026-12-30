import {
  CAPTURE_VERSION,
  type CaptureCandidate,
  type CaptureCandidateIdentity,
  type CaptureFailureReason,
  type CaptureKeywordInjection,
  type ProbeCapturePayload,
  type StructuralFloorRow,
  type StructuralFloorSeat,
} from '@/lib/db'
import { redactSecretsInText } from '@/lib/diagnostics'
import type { EmbedderErrorKind } from '@/lib/embedder'
import {
  buildQueryStack,
  countTokens,
  entityHead,
  entityStateLines,
  itemLine,
  lines,
  tokenCost,
  TOKENIZER_IDENTITY,
  type Candidate,
  type CandidateTrace,
  type EntityRow,
  type KeywordInjection,
  type LoreRow,
  type QueryRedundancy,
  type QuerySpec,
  type QueryStack,
  type RankedType,
  type RankerParams,
  type RetrievalPartial,
  type RetrievalSuccess,
  type RetrievalType,
  type StructuralFloor,
  type StateLineOptions,
  type ThreadRow,
} from '@/lib/retrieval'
import { messageOf } from '@/lib/thrown'
import type { EntityViews } from '@/lib/world'

import { vectorToBase64 } from './vector-codec'

export type CaptureFailure = {
  reason: CaptureFailureReason
  /** What was thrown, or a returned failure's own text: raw, for captureFailureDetail to read. */
  detail: unknown
}

/** The pass never started: one of the phase's own steps failed, or composing the embed deps did. */
export type PassNotStarted = { stage: 'resolve' | 'pre_read' | 'sync' }

/**
 * What the phase hands the capture. No cancelled arm: a user stop is no fault and writes no
 * capture (probe.md → Failed captures). A failed pass is always captured light.
 */
export type CaptureOutcome =
  | { ok: true; mode: 'light' | 'deep'; embeddingModelId: string; success: RetrievalSuccess }
  | {
      ok: false
      /** Null when a resolve failure found no model named on the story. */
      embeddingModelId: string | null
      failure: CaptureFailure
      reached: RetrievalPartial | PassNotStarted
    }

// A failure the pass returns is captured under its own kind, so each kind must be a reason.
type EmbedderKindsAreReasons = [EmbedderErrorKind] extends [CaptureFailureReason] ? true : never
const _embedderKindsAreReasons: EmbedderKindsAreReasons = true
void _embedderKindsAreReasons

const FAILURE_DETAIL_MAX_LENGTH = 1_000

/** A failure's text as a capture stores it and the log prints it (probe.md → Failed captures). */
export function captureFailureDetail(source: unknown): string {
  // Redacted before the cap: a key cut at the limit leaves a fragment no substring pass matches.
  const text = redactSecretsInText(messageOf(source)).trim()
  if (text === '') return 'unknown error'
  // Code points, so the cut never leaves half a surrogate pair.
  const points = Array.from(text)
  return points.length <= FAILURE_DETAIL_MAX_LENGTH
    ? text
    : `${points.slice(0, FAILURE_DETAIL_MAX_LENGTH - 1).join('')}…`
}

export type CapturePayloadInput = {
  branchId: string
  targetEntryId: string
  actionId: string
  entryNumber: number
  /** The whole action this turn answers; null when the branch's tail isn't one. */
  userAction: string | null
  chapterNumber: number
  capturedAt: number
  params: RankerParams
  settings: Omit<ProbeCapturePayload['params'], 'ranker'>
  /** As the phase composed it: the mode-dependent rule and protected-buffer spillover are its to
   * resolve. Counted in the build, which only a capture being written reaches. */
  promptBuffer: string
  /** The scan surface the pass ran with (retrieval.md → Keyword scan surface). */
  scanText: string
  outcome: CaptureOutcome
}

export const ACTION_EXCERPT_LENGTH = 120

// Code points, not UTF-16 units: a cut through a surrogate pair stores half an emoji.
const excerptOf = (action: string): string =>
  Array.from(action).slice(0, ACTION_EXCERPT_LENGTH).join('')

const identityOf = (c: Candidate): CaptureCandidateIdentity => {
  switch (c.kind) {
    case 'entity':
      return { target_kind: 'entity', entity_kind: c.entity.kind, status: c.entity.status }
    case 'lore':
      return { target_kind: 'lore' }
    case 'happening':
      return { target_kind: 'happening', common_knowledge: c.commonKnowledge }
    case 'thread':
      return { target_kind: 'thread', status: c.status }
    case 'chapter':
      return { target_kind: 'chapter', chapter_number: c.chapterNumber }
  }
}

// The ranker leaves a pre-filtered row unpriced. A deep simulation can lift one, so a deep capture
// prices it.
const candidateOf = (
  t: CandidateTrace,
  mode: 'light' | 'deep',
  candidate: Candidate,
  price: (text: string) => number,
): CaptureCandidate => {
  const deep = mode === 'deep'
  return {
    ...identityOf(candidate),
    target_id: t.id,
    display_name: t.displayName,
    display_text: deep ? candidate.renderedText : t.renderedText,
    sims: [...t.sims],
    sim_blend: t.simBlend,
    recency_factor: t.recencyFactor,
    pin_signal: t.pinSignal,
    chapters_old: t.chaptersOld,
    kw_boost_value: t.kwBoostValue,
    keyword_hit: candidate.keywordHits.length > 0,
    chapter_boost_applied: t.chapterBoostApplied,
    bypass_triggered: t.bypassTriggered,
    final_score: t.finalScore,
    mmr_score: t.mmrScore,
    mmr_rank: t.mmrRank,
    selected: t.selected,
    drop_reason: t.dropReason,
    tokens_estimated: t.tokensEstimated ?? (deep ? price(candidate.renderedText) : null),
    embedding_stale: t.embeddingStale,
    ...(deep ? { vector: vectorToBase64(candidate.vector) } : {}),
  }
}

const injectionOf = (i: KeywordInjection): CaptureKeywordInjection => ({
  target_kind: i.row.kind,
  target_id: i.row.id,
  display_name: i.row.displayName,
  terms: [...i.terms],
  tokens_estimated: i.tokensEstimated,
  seated: i.seated,
  priority: i.priority,
})

const poolOf = (
  type: RetrievalType,
  bundle: RankedType | undefined,
  mode: 'light' | 'deep',
  params: RankerParams,
): ProbeCapturePayload['pools'][RetrievalType] => {
  if (bundle === undefined) return []
  const traceById = new Map(bundle.traces.map((trace) => [trace.id, trace]))
  const price = (text: string): number => tokenCost(text, type, { params, countTokens })
  return bundle.pool.map((candidate) => {
    const trace = traceById.get(candidate.id)
    if (trace === undefined) throw new Error(`ranked candidate ${candidate.id} has no trace`)
    return candidateOf(trace, mode, candidate, price)
  })
}

const funnelOf = (bundle: RankedType | undefined): ProbeCapturePayload['funnels'][RetrievalType] =>
  bundle === undefined
    ? { pool_size: 0, pre_filtered_size: 0, selected_count: 0, tokens_used: 0, type_budget: 0 }
    : {
        pool_size: bundle.funnel.poolSize,
        pre_filtered_size: bundle.funnel.preFilteredSize,
        selected_count: bundle.funnel.selectedCount,
        tokens_used: bundle.funnel.tokensUsed,
        type_budget: bundle.funnel.typeBudget,
      }

const queryOf = (q: QuerySpec, redundancy: QueryRedundancy | null) => ({
  text: q.text,
  token_count: countTokens(q.text),
  source: q.source,
  redundancy: redundancy?.ratio ?? null,
  redundancy_k: redundancy?.k ?? null,
})

// A pass that failed before building a stack still captures the fixed slots, so
// the probe has a row for each rather than showing no queries at all.
const ABSENT_QUERY_STACK = buildQueryStack({
  userAction: '',
  sceneEntityNames: [],
  currentLocationName: null,
  activeThreadTitles: [],
  eraName: null,
  piggybackSummary: null,
})

// No query vector in either mode: MMR compares candidates with each other, and a re-blend reads
// the per-row `sims` (probe.md → Deep mode).
//
// `redundancy` is indexed defensively: a partial with no stack of its own carries
// an empty array beside ABSENT_QUERY_STACK's three specs.
const queriesOf = (
  stack: QueryStack | null,
  redundancy: readonly (QueryRedundancy | null)[],
): ProbeCapturePayload['queries'] =>
  (stack ?? ABSENT_QUERY_STACK).specs.map((q, i) => queryOf(q, redundancy[i] ?? null))

// probe.md → Structural floor. Omits piggybackFires' `[id]` affixes, decided after retrieval, so
// a lower bound on those turns. Item lines count on the item's own row only, never twice.
const stateLinesOf = (
  e: Pick<EntityRow, 'id' | 'kind'>,
  views: EntityViews,
  options: StateLineOptions,
): string[] => entityStateLines(views.kinded(e.id, e.kind), options)

const sceneEntityText = (
  e: Pick<EntityRow, 'id' | 'kind' | 'name' | 'description'>,
  views: EntityViews,
): string =>
  lines(
    `## ${e.name}`,
    e.description?.trim() ? e.description : null,
    ...stateLinesOf(e, views, { here: true, held: 'label' }),
  )

const currentLocationText = (
  e: Pick<EntityRow, 'id' | 'kind' | 'name' | 'description'>,
  views: EntityViews,
  chain: readonly string[],
): string =>
  [
    [
      e.name,
      chain.length > 0 ? ` — in ${chain.join(' › ')}` : '',
      // Liquid's `blank` matches whitespace too, so the template leaves such a description out.
      e.description?.trim() ? `: ${e.description}` : '',
    ].join(''),
    ...stateLinesOf(e, views, { here: true, held: null }),
    ...(views.looseAt(e.id).length > 0 ? ['Here:'] : []),
  ].join('\n')

// A pinned row and a scene's faction share memory-blocks.ts's one row shape.
const memoryRowText = (
  e: Pick<EntityRow, 'id' | 'kind' | 'name' | 'description' | 'status'>,
  views: EntityViews,
): string => [entityHead(e), ...stateLinesOf(e, views, { here: false, held: null })].join('\n')

const activeThreadText = (t: Pick<ThreadRow, 'title' | 'description'>): string =>
  lines(t.title, t.description)

const alwaysThreadText = (t: Pick<ThreadRow, 'title' | 'description' | 'status'>): string =>
  lines(`${t.title} (${t.status})`, t.description)

const alwaysLoreText = (l: Pick<LoreRow, 'title' | 'body'>): string => lines(l.title, l.body)

const floorRowsOf = (floor: StructuralFloor | null): StructuralFloorRow[] => {
  if (floor === null) return []
  const { views } = floor
  const rows: StructuralFloorRow[] = []
  const push = (seat: StructuralFloorSeat, id: string, name: string, texts: readonly string[]) =>
    rows.push({
      ...seat,
      target_id: id,
      display_name: name,
      tokens: texts.reduce((sum, text) => sum + countTokens(text), 0),
    })

  // Each in-scene holder's Holds lists its items, so an older write's two-holder item prints twice.
  const sceneHoldings = floor.sceneEntities
    .filter((e) => e.kind === 'character')
    .flatMap((e) => views.of(e.id, 'character').holdings)
  const heldLines = (itemId: string): string[] =>
    sceneHoldings.filter((h) => h.id === itemId).map((h) => itemLine(h, null))
  const looseLine = (e: Pick<EntityRow, 'id' | 'name' | 'description'>): string =>
    itemLine(
      { name: e.name, description: e.description, condition: views.of(e.id, 'item').condition },
      null,
    )
  const here = floor.currentLocation?.id
  // `Here:` lists every item lying here, one an older write left held as well included.
  const hereLines = (e: Pick<EntityRow, 'id' | 'name' | 'description'>): string[] =>
    here !== undefined && views.of(e.id, 'item').location?.id === here ? [looseLine(e)] : []

  // An in-scene item a holder in the scene holds, or one lying here, renders as those lines alone,
  // and its source names the first that lists it, as the template reads them.
  for (const e of floor.sceneEntities) {
    const held = e.kind === 'item' ? heldLines(e.id) : []
    const lying = e.kind === 'item' ? hereLines(e) : []
    const source = held.length > 0 ? 'held_item' : lying.length > 0 ? 'loose_item' : 'scene_entity'
    const listed = [...held, ...lying]
    push(
      { target_kind: 'entity', source },
      e.id,
      e.name,
      listed.length > 0 ? listed : [sceneEntityText(e, views)],
    )
  }
  if (floor.currentLocation) {
    const location = floor.currentLocation
    push({ target_kind: 'entity', source: 'current_location' }, location.id, location.name, [
      currentLocationText(location, views, floor.currentLocationChain),
    ])
  }
  for (const e of floor.sceneFactions)
    push({ target_kind: 'entity', source: 'scene_faction' }, e.id, e.name, [
      memoryRowText(e, views),
    ])
  for (const e of floor.heldItems) {
    const held = heldLines(e.id)
    if (held.length === 0) throw new Error(`held item ${e.id} has no in-scene holder listing it`)
    push({ target_kind: 'entity', source: 'held_item' }, e.id, e.name, [...held, ...hereLines(e)])
  }
  for (const e of floor.looseItems)
    push({ target_kind: 'entity', source: 'loose_item' }, e.id, e.name, [looseLine(e)])
  for (const t of floor.activeThreads)
    push({ target_kind: 'thread', source: 'active_thread' }, t.id, t.title, [activeThreadText(t)])
  for (const e of floor.alwaysEntities)
    push({ target_kind: 'entity', source: 'always' }, e.id, e.name, [memoryRowText(e, views)])
  for (const l of floor.alwaysLore)
    push({ target_kind: 'lore', source: 'always' }, l.id, l.title, [alwaysLoreText(l)])
  for (const t of floor.alwaysThreads)
    push({ target_kind: 'thread', source: 'always' }, t.id, t.title, [alwaysThreadText(t)])
  return rows
}

// What a pass that never started reached; queriesOf still writes its three absent slots.
const NOTHING_REACHED: Omit<RetrievalPartial, 'stage'> = {
  queries: null,
  floor: null,
  bundles: {},
  keywordInjections: [],
  queryRedundancy: [],
}

export function buildCapturePayload(input: CapturePayloadInput): ProbeCapturePayload {
  const { outcome } = input
  const mode = outcome.ok ? outcome.mode : 'light'
  const {
    queries: stack,
    floor,
    bundles,
    keywordInjections,
    queryRedundancy,
  } = outcome.ok
    ? outcome.success
    : 'queries' in outcome.reached
      ? outcome.reached
      : NOTHING_REACHED

  return {
    branch_id: input.branchId,
    target_entry_id: input.targetEntryId,
    action_id: input.actionId,
    entry_number: input.entryNumber,
    action_excerpt: input.userAction === null ? '' : excerptOf(input.userAction),
    chapter_number: input.chapterNumber,
    captured_at: input.capturedAt,
    capture_mode: mode,
    embedding_model_id: outcome.embeddingModelId,
    capture_version: CAPTURE_VERSION,
    tokenizer: { ...TOKENIZER_IDENTITY },
    params: {
      ranker: input.params,
      ...input.settings,
      retrievalBudgets: { ...input.settings.retrievalBudgets },
      keywordRetrieval: { ...input.settings.keywordRetrieval },
    },
    queries: queriesOf(stack, queryRedundancy),
    scan_text: input.scanText,
    pools: {
      entities: poolOf('entities', bundles.entities, mode, input.params),
      lore: poolOf('lore', bundles.lore, mode, input.params),
      happenings: poolOf('happenings', bundles.happenings, mode, input.params),
      threads: poolOf('threads', bundles.threads, mode, input.params),
      chapters: poolOf('chapters', bundles.chapters, mode, input.params),
    },
    funnels: {
      entities: funnelOf(bundles.entities),
      lore: funnelOf(bundles.lore),
      happenings: funnelOf(bundles.happenings),
      threads: funnelOf(bundles.threads),
      chapters: funnelOf(bundles.chapters),
    },
    structural_floor: floorRowsOf(floor),
    keyword_injections: keywordInjections.map(injectionOf),
    prompt_buffer_tokens: countTokens(input.promptBuffer),
    // Zero on a failure: the pass's one dirty-row scalar has no per-type split.
    stale_counts: outcome.ok
      ? { ...outcome.success.staleCounts }
      : { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 },
    ...(outcome.ok
      ? { failure_reason: null, failure_stage: null, failure_detail: null }
      : {
          failure_reason: outcome.failure.reason,
          failure_stage: outcome.reached.stage,
          failure_detail: captureFailureDetail(outcome.failure.detail),
        }),
  }
}
