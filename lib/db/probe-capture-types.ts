import type { QuerySource, RankerParams, RetrievalType } from '@/lib/retrieval'

import type { ThreadStatus } from './enums'
import type { StorySettings } from './stories/story-config-schema'
import type { Entity } from './types'

/**
 * Why a candidate did not reach the prompt. Owned here because the probe capture
 * persists it; lib/retrieval imports this rather than restating it, so adding a
 * reason cannot land on one side of the snake_case mapping only.
 */
export type DropReason =
  | 'pre_filtered'
  | 'below_threshold'
  | 'over_budget'
  | 'candidate_too_large'
  | 'not_dropped'

/** The pass's stages in execution order, persisted by captures (probe.md → Failed captures). */
export const RETRIEVAL_STAGES = [
  'sync',
  'source_load',
  'floor_queries',
  'query_embed',
  'knn',
  'rank_chapters',
  'happenings_pool',
  'rank_all',
] as const
export type RetrievalStage = (typeof RETRIEVAL_STAGES)[number]

/**
 * Why a captured pass failed (probe.md → Failed captures). Apart from EmbedderErrorKind, which
 * is locked to the IPC envelope; lib/probe compile-checks that each of its kinds is one of these.
 */
export const CAPTURE_FAILURE_REASONS = ['init', 'call', 'unexpected'] as const
export type CaptureFailureReason = (typeof CAPTURE_FAILURE_REASONS)[number]

/** Where a captured pass failed, in execution order: the phase's two steps, then the pass's. */
export const CAPTURE_FAILURE_STAGES = ['resolve', 'pre_read', ...RETRIEVAL_STAGES] as const
export type CaptureFailureStage = (typeof CAPTURE_FAILURE_STAGES)[number]

/**
 * What a pool row was at capture time, which no score records (probe.md → What gets captured).
 * Joined live, it would print today's status beside an old turn.
 */
export type CaptureCandidateIdentity =
  | { target_kind: 'entity'; entity_kind: Entity['kind']; status: Entity['status'] }
  | { target_kind: 'lore' }
  /** Common knowledge forces pin_signal 0 and recency_factor 1 in the ranker. */
  | { target_kind: 'happening'; common_knowledge: boolean }
  | { target_kind: 'thread'; status: ThreadStatus }
  | { target_kind: 'chapter'; chapter_number: number }

type CaptureCandidate = CaptureCandidateIdentity & {
  target_id: string
  display_name: string
  /**
   * The exact string the ranker measured, or would have. Null for a pre-filtered row of a
   * light capture, which no edit can lift; `tokens_estimated` is null there too.
   */
  display_text: string | null
  /**
   * Per-query cosines, positionally aligned with the payload's `queries`. Null
   * where that query produced no vector — which 0 cannot express.
   */
  sims: (number | null)[]
  sim_blend: number
  recency_factor: number
  pin_signal: number
  /** Clamped as the decay exponent read it, so a replay cannot diverge. */
  chapters_old: number
  kw_boost_value: number
  /** Whether a keyword matched, which `kw_boost_value` can't say under a kw_boost of 0. */
  keyword_hit: boolean
  chapter_boost_applied: boolean
  bypass_triggered: boolean
  final_score: number
  /** Post-MMR; null on a pre-filtered row, which never reached MMR. */
  mmr_score: number | null
  mmr_rank: number | null
  selected: boolean
  drop_reason: DropReason
  tokens_estimated: number | null
  embedding_stale: boolean
  /** Deep captures only: base64 of the vector's `Float32` bytes, little-endian. */
  vector?: string
}

/**
 * One row a keyword hit matched (probe.md → Keyword injections). Not a CaptureCandidate: a seated
 * match never reached the ranker, so scoring it would invent numbers. One the budget cap cut
 * (`seated` false) stays in its type's pool and is ranked too when a query found it.
 * `priority` = overflow order.
 */
type CaptureKeywordInjection = {
  target_kind: 'entity' | 'lore'
  target_id: string
  display_name: string
  terms: string[]
  tokens_estimated: number
  seated: boolean
  priority: number
}

type PoolFunnelSummary = {
  pool_size: number
  pre_filtered_size: number
  selected_count: number
  /** Can be null in a stored capture whose budget for the type was bad: JSON keeps no NaN. */
  tokens_used: number | null
  /** Null as `tokens_used` is. */
  type_budget: number | null
}

/** The floor seat a row took, tagged as the template renders it (probe.md → Structural floor). */
export const STRUCTURAL_FLOOR_SOURCES = [
  'scene_entity',
  'current_location',
  'scene_faction',
  'held_item',
  'loose_item',
  'active_thread',
  'always',
] as const
export type StructuralFloorSource = (typeof STRUCTURAL_FLOOR_SOURCES)[number]

/** Pinned entities, lore and threads all read `always`; `target_kind` tells them apart. */
export type StructuralFloorSeat =
  | { target_kind: 'entity'; source: Exclude<StructuralFloorSource, 'active_thread'> }
  | { target_kind: 'thread'; source: 'active_thread' | 'always' }
  | { target_kind: 'lore'; source: 'always' }

export type StructuralFloorRow = StructuralFloorSeat & {
  target_id: string
  /** The name or title at capture time, so a renamed or deleted row stays legible. */
  display_name: string
  tokens: number
}

type CaptureQuery = {
  text: string
  token_count: number
  source: QuerySource
  /**
   * Q4 only (retrieval.md → Redundancy): the share of this query's own pre-filter
   * top-K the structural floor had already seated. Null on the three fixed slots and
   * on a query whose top-K came back empty.
   */
  redundancy: number | null
  /**
   * The realised size of the cut `redundancy` was measured over, below REDUNDANCY_K
   * only on a corpus too small to fill it. Stored because at small `k` the ratio
   * describes the corpus rather than the query, and nothing else in the capture says
   * so — `funnels.pool_size` is the post-filter size, not this.
   */
  redundancy_k: number | null
}

/** A new ranker tunable must be a type error here, not a silently absent capture field. */
type CaptureParamsSnapshot = {
  ranker: RankerParams
  /** The decode proves the keys alone: a bad budget comes back as it was stored, null included. */
  retrievalBudgets: Record<RetrievalType, number>
  fullChapterInBuffer: boolean
  partialChapterBuffer: number
  protectedBuffer: number
  /** Whole, as the simulator reads its cascade. */
  keywordRetrieval: StorySettings['keywordRetrieval']
}

/**
 * Which vocabulary priced tokens_estimated; decodeCapture logs a change at debug and still decodes.
 * `encoding` isn't TOKENIZER_IDENTITY's literal: a stored capture's type must not follow today's.
 */
type CaptureTokenizer = { encoding: string; version: string }

/**
 * Bumped when a captured field's shape or meaning changes, so a decode refuses
 * rather than misreading an older payload. 5 added keyword_injections; 6 made
 * the query stack variable-length; 7 added per-Q4 redundancy; 8 split the failure
 * taxonomy from the embedder's, added stage and detail, floor names and sources,
 * and the probe screens' fields; 9 stores a deep row's vector as base64 of its
 * Float32 bytes; 10 added keyword_hit, and in a deep capture the text and cost of the
 * pre-filtered rows.
 */
export const CAPTURE_VERSION = 10 as const

/** In the payload too, so one can refuse simulation without its row (probe.md → Failed captures). */
type CaptureFailureFields =
  | { failure_reason: null; failure_stage: null; failure_detail: null }
  | {
      failure_reason: CaptureFailureReason
      failure_stage: CaptureFailureStage
      /** Redacted, trimmed and capped (lib/probe → captureFailureDetail). */
      failure_detail: string
    }

export type ProbeCapturePayload = {
  capture_version: number
  branch_id: string
  target_entry_id: string
  /** The run's: the reply's create delta carries it too, so a capture finds the reply it fed. */
  action_id: string
  /** Stored, not joined: a failed turn takes its user action with it, and a later turn reuses the position. */
  entry_number: number
  /** The user action's first 120 code points; '' when the tail was not one. */
  action_excerpt: string
  /** The chapter open at capture time. */
  chapter_number: number
  captured_at: number
  capture_mode: 'light' | 'deep'
  /** Null on a `resolve` failure whose story names no model. */
  embedding_model_id: string | null
  tokenizer: CaptureTokenizer
  params: CaptureParamsSnapshot
  /** Three to six: the fixed Q1-Q3 slots, absent ones included, plus one per emitted Q4. */
  queries: CaptureQuery[]
  /**
   * The narrative text kw_boost_value matched against, never embedded and defined
   * independently of `queries` (probe.md → Keyword scan surface). Both modes.
   */
  scan_text: string
  pools: Record<RetrievalType, CaptureCandidate[]>
  funnels: Record<RetrievalType, PoolFunnelSummary>
  structural_floor: StructuralFloorRow[]
  /**
   * Present only while `keywordRetrieval.mode` is `inject`, empty otherwise. A
   * seated row consumed budget and appears in no pool, so it is reported here.
   */
  keyword_injections: CaptureKeywordInjection[]
  /**
   * Prompt-buffer cost as one number, not floor rows: the floor is a token
   * ledger and buffered entries carry no retrieval identity, so N rows would
   * add bulk without adding a tunable. Normally the largest floor term, so a
   * capture without it under-reports what the pools competed over
   * (probe.md → Structural floor).
   */
  prompt_buffer_tokens: number
  stale_counts: Record<RetrievalType, number>
} & CaptureFailureFields

export type { CaptureCandidate, CaptureKeywordInjection }
