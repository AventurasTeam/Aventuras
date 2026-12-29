import {
  CAPTURE_FAILURE_REASONS,
  CAPTURE_FAILURE_STAGES,
  entities,
  STRUCTURAL_FLOOR_SOURCES,
  THREAD_STATUSES,
  type CaptureCandidate,
  type DropReason,
  type ProbeCapturePayload,
  type StructuralFloorSeat,
} from '@/lib/db'
import type {
  CandidateKind,
  KeywordInjection,
  QuerySource,
  RankerParams,
  RetrievalType,
} from '@/lib/retrieval'
import {
  MAX_EMITTED_QUERIES,
  QUERY_SLOT_OF_SOURCE,
  RETRIEVAL_TYPES,
  TYPE_OF_KIND,
} from '@/lib/retrieval'
import { ENTITY_STATUSES } from '@/lib/world'

export class CaptureShapeError extends Error {
  readonly field: string

  constructor(field: string, detail: string) {
    super(`capture payload ${field} ${detail}`)
    this.name = 'CaptureShapeError'
    this.field = field
  }
}

export class RankerParamsError extends Error {
  readonly field: string
  readonly detail: string

  constructor(field: string, detail: string) {
    super(`ranker param ${field} ${detail}`)
    this.name = 'RankerParamsError'
    this.field = field
    this.detail = detail
  }
}

const requireObject = (field: string, value: unknown): void => {
  if (value === null || typeof value !== 'object')
    throw new RankerParamsError(
      field,
      `must be an object, got ${value === null ? 'null' : typeof value}`,
    )
}

const inRange = (field: string, value: number, min: number, max: number): void => {
  if (!Number.isFinite(value))
    throw new RankerParamsError(field, `must be a finite number, got ${value}`)
  if (value < min || value > max)
    throw new RankerParamsError(field, `must be within [${min}, ${max}], got ${value}`)
}

const requireInteger = (field: string, value: number): void => {
  if (!Number.isInteger(value))
    throw new RankerParamsError(field, `must be an integer, got ${value}`)
}

// A decoded capture is JSON.parse'd through an unchecked cast, so a key — or
// a whole record — a current type promises can genuinely be absent at
// runtime (an older capture predating a tunable); left unguarded it reaches
// the ranker's decay exponent as NaN instead of failing here.
const eachNonNegative = (field: string, record: Readonly<Record<RetrievalType, number>>): void => {
  requireObject(field, record)
  for (const type of RETRIEVAL_TYPES) inRange(`${field}.${type}`, record[type], 0, Infinity)
}

const typeOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

// isFinite guards a format change only — JSON flattens NaN/Infinity to null before
// a capture is ever stored.
const requireFiniteOrNull = (field: string, value: unknown): void => {
  if (value !== null && !(typeof value === 'number' && Number.isFinite(value)))
    throw new CaptureShapeError(field, `must be a finite number or null, got ${typeOf(value)}`)
}

function requirePlainObject(
  field: string,
  value: unknown,
): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new CaptureShapeError(field, `must be an object, got ${typeOf(value)}`)
}

function requireArray(field: string, value: unknown): asserts value is unknown[] {
  if (!Array.isArray(value))
    throw new CaptureShapeError(field, `must be an array, got ${typeOf(value)}`)
}

const requireString = (field: string, value: unknown): void => {
  if (typeof value !== 'string')
    throw new CaptureShapeError(field, `must be a string, got ${typeOf(value)}`)
}

const requireBoolean = (field: string, value: unknown): void => {
  if (typeof value !== 'boolean')
    throw new CaptureShapeError(field, `must be a boolean, got ${typeOf(value)}`)
}

const shown = (value: unknown): string =>
  typeof value === 'string'
    ? JSON.stringify(value)
    : typeof value === 'number'
      ? String(value)
      : typeOf(value)

const requireMember = (field: string, value: unknown, members: readonly string[]): void => {
  if (typeof value !== 'string' || !members.includes(value))
    throw new CaptureShapeError(field, `must be one of ${members.join(', ')}, got ${shown(value)}`)
}

const requireTokens = (field: string, value: unknown): void => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new CaptureShapeError(field, `must be a finite non-negative number, got ${shown(value)}`)
}

const requireFinite = (field: string, value: unknown): void => {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new CaptureShapeError(field, `must be a finite number, got ${shown(value)}`)
}

const requireStringOrNull = (field: string, value: unknown): void => {
  if (value !== null && typeof value !== 'string')
    throw new CaptureShapeError(field, `must be a string or null, got ${typeOf(value)}`)
}

const requireTokensOrNull = (field: string, value: unknown): void => {
  if (value !== null) requireTokens(field, value)
}

const requireRankOrNull = (field: string, value: unknown): void => {
  if (value !== null && !(typeof value === 'number' && Number.isInteger(value) && value >= 0))
    throw new CaptureShapeError(field, `must be a whole number from 0 or null, got ${shown(value)}`)
}

const requireNonEmptyString = (field: string, value: unknown): void => {
  if (typeof value !== 'string' || value === '')
    throw new CaptureShapeError(
      field,
      `must be a non-empty string, got ${value === '' ? 'an empty one' : typeOf(value)}`,
    )
}

// Records, not lists: a member added to one of these types fails to compile here instead of being
// refused.
const INJECTED_KINDS = Object.keys({
  entity: true,
  lore: true,
} satisfies Record<KeywordInjection['row']['kind'], true>)
const CAPTURE_MODES = Object.keys({
  light: true,
  deep: true,
} satisfies Record<ProbeCapturePayload['capture_mode'], true>)
const KEYWORD_MODES = Object.keys({
  boost: true,
  inject: true,
} satisfies Record<ProbeCapturePayload['params']['keywordRetrieval']['mode'], true>)
const DROP_REASONS = Object.keys({
  pre_filtered: true,
  below_threshold: true,
  over_budget: true,
  candidate_too_large: true,
  not_dropped: true,
} satisfies Record<DropReason, true>)
const FLOOR_KINDS = Object.keys({
  entity: true,
  lore: true,
  thread: true,
} satisfies Record<StructuralFloorSeat['target_kind'], true>)
const FUNNEL_FIELDS = Object.keys({
  pool_size: true,
  pre_filtered_size: true,
  selected_count: true,
  tokens_used: true,
  type_budget: true,
} satisfies Record<keyof ProbeCapturePayload['funnels'][RetrievalType], true>)
// The two funnel figures the ranker works out from the type's budget.
const FROM_BUDGET: readonly string[] = [
  'tokens_used',
  'type_budget',
] satisfies (keyof ProbeCapturePayload['funnels'][RetrievalType])[]
const QUERY_SOURCES = Object.keys(QUERY_SLOT_OF_SOURCE)

// The order buildQueryStack writes, which every row's `sims` follows.
const FIXED_SOURCES = [
  'user_action',
  'structural_digest',
  'piggyback_summary',
] as const satisfies readonly QuerySource[]
const EMITTED_SOURCE = 'classifier_emitted' satisfies QuerySource

const SCORE_FIELDS = [
  'sim_blend',
  'recency_factor',
  'pin_signal',
  'chapters_old',
  'kw_boost_value',
  'final_score',
] as const satisfies readonly (keyof CaptureCandidate)[]
const FLAG_FIELDS = [
  'selected',
  'bypass_triggered',
  'chapter_boost_applied',
  'keyword_hit',
] as const satisfies readonly (keyof CaptureCandidate)[]

/** What the turn was and ran under, which no pool row says. */
function assertTurnFields(payload: Record<string, unknown>): void {
  requireMember('capture_mode', payload.capture_mode, CAPTURE_MODES)
  requireFinite('entry_number', payload.entry_number)
  requireFinite('chapter_number', payload.chapter_number)
  requireString('action_excerpt', payload.action_excerpt)
  requireStringOrNull('embedding_model_id', payload.embedding_model_id)
  requirePlainObject('tokenizer', payload.tokenizer)
  requireString('tokenizer.encoding', payload.tokenizer.encoding)
  requireString('tokenizer.version', payload.tokenizer.version)
  requireString('scan_text', payload.scan_text)
  requireTokens('prompt_buffer_tokens', payload.prompt_buffer_tokens)
  requirePlainObject('stale_counts', payload.stale_counts)
  for (const type of RETRIEVAL_TYPES)
    requireTokens(`stale_counts.${type}`, payload.stale_counts[type])
}

function assertRowValues(field: string, row: Record<string, unknown>): void {
  requireMember(`${field}.drop_reason`, row.drop_reason, DROP_REASONS)
  for (const key of SCORE_FIELDS) requireFinite(`${field}.${key}`, row[key])
  requireFiniteOrNull(`${field}.mmr_score`, row.mmr_score)
  requireRankOrNull(`${field}.mmr_rank`, row.mmr_rank)
  for (const key of FLAG_FIELDS) requireBoolean(`${field}.${key}`, row[key])
  requireStringOrNull(`${field}.display_text`, row.display_text)
  requireTokensOrNull(`${field}.tokens_estimated`, row.tokens_estimated)
}

function assertRowIdentity(field: string, kind: CandidateKind, row: Record<string, unknown>): void {
  switch (kind) {
    case 'entity':
      requireMember(`${field}.entity_kind`, row.entity_kind, entities.kind.enumValues)
      requireMember(`${field}.status`, row.status, ENTITY_STATUSES)
      return
    case 'thread':
      requireMember(`${field}.status`, row.status, THREAD_STATUSES)
      return
    case 'chapter':
      requireFinite(`${field}.chapter_number`, row.chapter_number)
      return
    case 'happening':
      requireBoolean(`${field}.common_knowledge`, row.common_knowledge)
      return
    case 'lore':
      return
  }
}

/**
 * Refuses a misshapen payload, so `decodeCapture` throws on it. No schema on purpose: a refused
 * capture can't be opened, so check only what would crash a consumer or pass as sound (past the
 * checksum, only a writer bug). Row fields are proven alone; agreement is the simulator's to test.
 */
export function assertCaptureShape(payload: unknown): asserts payload is ProbeCapturePayload {
  requirePlainObject('root', payload)
  const { params, pools, funnels } = payload

  requirePlainObject('params', params)
  requirePlainObject('params.keywordRetrieval', params.keywordRetrieval)
  // Missing, either would read as no cascade, and the simulator would call faithful a type whose
  // seats the edit can move.
  const { cascade, cascadeMaxDepth, mode, budgetShare, scanEntries } = params.keywordRetrieval
  requireBoolean('params.keywordRetrieval.cascade', cascade)
  if (!Number.isInteger(cascadeMaxDepth) || (cascadeMaxDepth as number) < 1)
    throw new CaptureShapeError(
      'params.keywordRetrieval.cascadeMaxDepth',
      `must be an integer of at least 1, got ${shown(cascadeMaxDepth)}`,
    )
  // Inspect's settings line sets these beside the story's own, where a missing one would read as
  // changed since.
  requireMember('params.keywordRetrieval.mode', mode, KEYWORD_MODES)
  requireFinite('params.keywordRetrieval.budgetShare', budgetShare)
  requireFinite('params.keywordRetrieval.scanEntries', scanEntries)
  requireBoolean('params.fullChapterInBuffer', params.fullChapterInBuffer)
  requireFinite('params.partialChapterBuffer', params.partialChapterBuffer)
  requireFinite('params.protectedBuffer', params.protectedBuffer)
  assertTurnFields(payload)

  requirePlainObject('pools', pools)
  for (const type of RETRIEVAL_TYPES) requireArray(`pools.${type}`, pools[type])
  requireArray('keyword_injections', payload.keyword_injections)
  // Length is a floor, not an equality: the three fixed slots are always
  // captured, absent ones included, and the emitted tail varies per turn.
  if (!Array.isArray(payload.queries) || payload.queries.length < 3)
    throw new CaptureShapeError('queries', 'must carry at least the three fixed query slots')
  // `source` is dereferenced to pick the entry's blend weight, so a query the
  // payload carries as a non-object reaches the simulator as a TypeError.
  payload.queries.forEach((query, i) => {
    const field = `queries[${i}]`
    requirePlainObject(field, query)
    requireMember(`${field}.source`, query.source, QUERY_SOURCES)
    // Q4-only, but shape-checked on every entry: which source may carry what isn't proven here.
    // No range check: a capture with a bad pair has to open and say so.
    requireFiniteOrNull(`${field}.redundancy`, query.redundancy)
    requireFiniteOrNull(`${field}.redundancy_k`, query.redundancy_k)
    requireString(`${field}.text`, query.text)
    requireTokens(`${field}.token_count`, query.token_count)
    const expected = i < FIXED_SOURCES.length ? FIXED_SOURCES[i] : EMITTED_SOURCE
    if (query.source !== expected)
      throw new CaptureShapeError(
        `${field}.source`,
        `must be ${expected}, got ${shown(query.source)}`,
      )
  })
  const emittedCount = payload.queries.length - FIXED_SOURCES.length
  if (emittedCount > MAX_EMITTED_QUERIES)
    throw new CaptureShapeError(
      'queries',
      `must carry at most ${MAX_EMITTED_QUERIES} emitted queries, got ${emittedCount}`,
    )
  // blendSims indexes sims positionally against queries, so a non-array dies at
  // replay's `[...r.sims]` spread and a non-number blends to NaN unmarked.
  const queryCount = payload.queries.length
  const deep = payload.capture_mode === 'deep'
  for (const [kind, type] of Object.entries(TYPE_OF_KIND) as [CandidateKind, RetrievalType][]) {
    ;(pools[type] as unknown[]).forEach((candidate, i) => {
      const field = `pools.${type}[${i}]`
      requirePlainObject(field, candidate)
      const { target_kind, target_id, display_name, sims } = candidate
      requireArray(`${field}.sims`, sims)
      if (sims.length !== queryCount)
        throw new CaptureShapeError(
          `${field}.sims`,
          `must carry one value per query, got ${sims.length} for ${queryCount}`,
        )
      sims.forEach((sim, j) => requireFiniteOrNull(`${field}.sims[${j}]`, sim))
      if (target_kind !== kind)
        throw new CaptureShapeError(
          `${field}.target_kind`,
          `must be ${kind}, got ${shown(target_kind)}`,
        )
      requireString(`${field}.target_id`, target_id)
      requireString(`${field}.display_name`, display_name)
      assertRowValues(field, candidate)
      assertRowIdentity(field, kind, candidate)
      if (deep) {
        // By type alone: a replay decodes it, and names the row whose vector it can't read.
        requireNonEmptyString(`${field}.vector`, candidate.vector)
        // No null here: a replay can lift any row, and seats it at this cost.
        requireString(`${field}.display_text`, candidate.display_text)
        requireTokens(`${field}.tokens_estimated`, candidate.tokens_estimated)
      }
    })
  }
  // All three required-and-nullable, `undefined` refused, not defaulted: replayType reads the
  // payload alone, and a failed pass must read as failed there.
  const reason = payload.failure_reason
  const stage = payload.failure_stage
  const detail = payload.failure_detail
  if (reason !== null) requireMember('failure_reason', reason, CAPTURE_FAILURE_REASONS)
  if (stage !== null) requireMember('failure_stage', stage, CAPTURE_FAILURE_STAGES)
  requireStringOrNull('failure_detail', detail)
  const set = [reason, stage, detail].filter((value) => value !== null).length
  if (set !== 0 && set !== 3)
    throw new CaptureShapeError(
      'failure_reason, failure_stage and failure_detail',
      `must be all null or all set, got ${set} of 3 set`,
    )

  requireArray('structural_floor', payload.structural_floor)
  payload.structural_floor.forEach((row, i) => {
    const field = `structural_floor[${i}]`
    requirePlainObject(field, row)
    requireMember(`${field}.target_kind`, row.target_kind, FLOOR_KINDS)
    for (const key of ['target_id', 'display_name'] as const)
      requireString(`${field}.${key}`, row[key])
    requireMember(`${field}.source`, row.source, STRUCTURAL_FLOOR_SOURCES)
    requireTokens(`${field}.tokens`, row.tokens)
  })

  requirePlainObject('params.retrievalBudgets', params.retrievalBudgets)
  // The keys, not their values: the simulator range-checks those and an edit can repair one, but
  // its merge walks the captured keys, so it can't supply a missing one.
  for (const type of RETRIEVAL_TYPES)
    if (params.retrievalBudgets[type] === undefined)
      throw new CaptureShapeError(`params.retrievalBudgets.${type}`, 'must be there, got undefined')
  requirePlainObject('funnels', funnels)
  for (const type of RETRIEVAL_TYPES) {
    const funnel = funnels[type]
    requirePlainObject(`funnels.${type}`, funnel)
    // A bad budget reaches those two, stored as a number or null, and the capture has to open for
    // an edit to repair it.
    const budget = params.retrievalBudgets[type]
    const sound = Number.isFinite(budget) && (budget as number) >= 0
    for (const key of FUNNEL_FIELDS) {
      const check = sound || !FROM_BUDGET.includes(key) ? requireTokens : requireFiniteOrNull
      check(`funnels.${type}.${key}`, funnel[key])
    }
  }
  // A seat charges its type's budget and is listed by identity: one missing any of these
  // simulates to a selection the pass never made.
  payload.keyword_injections.forEach((row, i) => {
    const field = `keyword_injections[${i}]`
    requirePlainObject(field, row)
    requireMember(`${field}.target_kind`, row.target_kind, INJECTED_KINDS)
    requireBoolean(`${field}.seated`, row.seated)
    requireTokens(`${field}.tokens_estimated`, row.tokens_estimated)
    requireString(`${field}.target_id`, row.target_id)
    requireString(`${field}.display_name`, row.display_name)
    requireArray(`${field}.terms`, row.terms)
    row.terms.forEach((term, j) => requireString(`${field}.terms[${j}]`, term))
    requireFinite(`${field}.priority`, row.priority)
  })
}

/**
 * The ranker defends pinSignal and chaptersOld inline (ranker.ts) because they
 * arrive unvalidated from the probe's per-row override; the ten params here
 * share that source — a stored capture, not code — and get nothing. Code
 * cannot retune them (the constants are frozen), so this runs wherever a
 * capture's params snapshot re-enters the ranker.
 */
export function assertRankerParams(params: RankerParams): void {
  requireObject('params', params)
  // At 0 no row's score counts; above 1 the diversity penalty inverts.
  inRange('lambdaDiv', params.lambdaDiv, Number.EPSILON, 1)
  inRange('tauRevive', params.tauRevive, 0, 1)
  inRange('minScoreThreshold', params.minScoreThreshold, 0, 1)
  inRange('kwBoost', params.kwBoost, 0, Infinity)
  // Floor at 1: it's a multiplier applied to a boosted score, so (0, 1)
  // demotes a chapter match instead of lifting it — the same inversion a
  // negative pinBoost commits against a pin.
  inRange('chapterBoost', params.chapterBoost, 1, Infinity)
  inRange('preFilterTopN', params.preFilterTopN, 1, Infinity)
  requireInteger('preFilterTopN', params.preFilterTopN)
  requireObject('weights', params.weights)
  for (const key of ['action', 'digest', 'summary', 'direct'] as const)
    inRange(`weights.${key}`, params.weights[key], 0, Infinity)
  eachNonNegative('lambda', params.lambda)
  eachNonNegative('pinBoost', params.pinBoost)
  eachNonNegative('typeOverhead', params.typeOverhead)
}
