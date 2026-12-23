import {
  CAPTURE_FAILURE_REASONS,
  CAPTURE_FAILURE_STAGES,
  STRUCTURAL_FLOOR_SOURCES,
  type ProbeCapturePayload,
} from '@/lib/db'
import type { KeywordInjection, RankerParams, RetrievalType } from '@/lib/retrieval'
import { RETRIEVAL_TYPES, TYPE_OF_KIND } from '@/lib/retrieval'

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

const requirePlainObject = (field: string, value: unknown): void => {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new CaptureShapeError(field, `must be an object, got ${typeOf(value)}`)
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

// A record, not a list: a kind added to InjectedRow fails to compile here instead of being refused.
const INJECTED_KINDS = Object.keys({
  entity: true,
  lore: true,
} satisfies Record<KeywordInjection['row']['kind'], true>)

/**
 * A decoded capture is a cast over JSON.parse, and a misshapen one has to fail here for
 * decodeCaptures to list it as corrupt. Not a schema on purpose: a refused capture can be deleted
 * but never opened, and past the payload's checksum only a writer bug leaves a bad field, so one
 * earns a check only where a consumer would crash on it or take the capture for a sound one.
 */
export function assertCaptureShape(decoded: unknown): asserts decoded is ProbeCapturePayload {
  requirePlainObject('root', decoded)
  const payload = decoded as Record<string, unknown>

  requirePlainObject('params', payload.params)
  const { keywordRetrieval } = payload.params as Record<string, unknown>
  requirePlainObject('params.keywordRetrieval', keywordRetrieval)
  // Missing, either would read as no cascade, and the simulator would call faithful a type whose
  // seats the edit can move.
  const { cascade, cascadeMaxDepth } = keywordRetrieval as Record<string, unknown>
  requireBoolean('params.keywordRetrieval.cascade', cascade)
  if (!Number.isInteger(cascadeMaxDepth) || (cascadeMaxDepth as number) < 1)
    throw new CaptureShapeError(
      'params.keywordRetrieval.cascadeMaxDepth',
      `must be an integer of at least 1, got ${shown(cascadeMaxDepth)}`,
    )
  requirePlainObject('pools', payload.pools)
  const pools = payload.pools as Record<string, unknown>
  for (const type of RETRIEVAL_TYPES) {
    if (!Array.isArray(pools[type]))
      throw new CaptureShapeError(`pools.${type}`, `must be an array, got ${typeOf(pools[type])}`)
  }
  if (!Array.isArray(payload.keyword_injections))
    throw new CaptureShapeError(
      'keyword_injections',
      `must be an array, got ${typeOf(payload.keyword_injections)}`,
    )
  // Length is a floor, not an equality: the three fixed slots are always
  // captured, absent ones included, and the emitted tail varies per turn.
  if (!Array.isArray(payload.queries) || payload.queries.length < 3)
    throw new CaptureShapeError('queries', 'must carry at least the three fixed query slots')
  // `source` is dereferenced to pick the entry's blend weight, so a query the
  // payload carries as a non-object reaches the simulator as a TypeError.
  payload.queries.forEach((query, i) => {
    requirePlainObject(`queries[${i}]`, query)
    requireString(`queries[${i}].source`, (query as Record<string, unknown>).source)
    // Q4-only in practice, but validated on every entry: this module proves shapes,
    // not which source may carry which field.
    requireFiniteOrNull(`queries[${i}].redundancy`, (query as Record<string, unknown>).redundancy)
    requireFiniteOrNull(
      `queries[${i}].redundancy_k`,
      (query as Record<string, unknown>).redundancy_k,
    )
  })
  // blendSims indexes sims positionally against queries, so a non-array dies at
  // replay's `[...r.sims]` spread and a non-number blends to NaN unmarked.
  const queryCount = payload.queries.length
  for (const [kind, type] of Object.entries(TYPE_OF_KIND)) {
    ;(pools[type] as unknown[]).forEach((candidate, i) => {
      const field = `pools.${type}[${i}]`
      requirePlainObject(field, candidate)
      const { target_kind, target_id, display_name, sims } = candidate as Record<string, unknown>
      if (!Array.isArray(sims))
        throw new CaptureShapeError(`${field}.sims`, `must be an array, got ${typeOf(sims)}`)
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
    })
  }
  // All three required-and-nullable, `undefined` refused, not defaulted: replayType reads the
  // payload alone, and a failed pass must read as failed there.
  const reason = payload.failure_reason
  const stage = payload.failure_stage
  const detail = payload.failure_detail
  if (reason !== null) requireMember('failure_reason', reason, CAPTURE_FAILURE_REASONS)
  if (stage !== null) requireMember('failure_stage', stage, CAPTURE_FAILURE_STAGES)
  if (detail !== null && typeof detail !== 'string')
    throw new CaptureShapeError('failure_detail', `must be a string or null, got ${typeOf(detail)}`)
  const set = [reason, stage, detail].filter((value) => value !== null).length
  if (set !== 0 && set !== 3)
    throw new CaptureShapeError(
      'failure_reason, failure_stage and failure_detail',
      `must be all null or all set, got ${set} of 3 set`,
    )

  if (!Array.isArray(payload.structural_floor))
    throw new CaptureShapeError(
      'structural_floor',
      `must be an array, got ${typeOf(payload.structural_floor)}`,
    )
  ;(payload.structural_floor as unknown[]).forEach((row, i) => {
    const field = `structural_floor[${i}]`
    requirePlainObject(field, row)
    const r = row as Record<string, unknown>
    for (const key of ['target_kind', 'target_id', 'display_name'] as const)
      requireString(`${field}.${key}`, r[key])
    requireMember(`${field}.source`, r.source, STRUCTURAL_FLOOR_SOURCES)
    requireTokens(`${field}.tokens`, r.tokens)
  })

  // The budgets' values stay unproven: the simulator range-checks them, and an edit can repair one.
  requirePlainObject(
    'params.retrievalBudgets',
    (payload.params as Record<string, unknown>).retrievalBudgets,
  )
  requirePlainObject('funnels', payload.funnels)
  const funnels = payload.funnels as Record<string, unknown>
  for (const type of RETRIEVAL_TYPES) {
    requirePlainObject(`funnels.${type}`, funnels[type])
  }
  // A seat charges its type's budget and is listed by identity: one missing any of these
  // simulates to a selection the pass never made.
  ;(payload.keyword_injections as unknown[]).forEach((row, i) => {
    const field = `keyword_injections[${i}]`
    requirePlainObject(field, row)
    const { target_kind, target_id, display_name, seated, tokens_estimated } = row as Record<
      string,
      unknown
    >
    requireMember(`${field}.target_kind`, target_kind, INJECTED_KINDS)
    requireBoolean(`${field}.seated`, seated)
    requireTokens(`${field}.tokens_estimated`, tokens_estimated)
    requireString(`${field}.target_id`, target_id)
    requireString(`${field}.display_name`, display_name)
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
  // 0 makes every type select nothing; above 1 inverts the diversity penalty.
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
