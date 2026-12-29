import { entities, THREAD_STATUSES, type Entity, type ProbeCapturePayload } from '@/lib/db'
import {
  QUERY_SLOT_OF_SOURCE,
  rankPerType,
  TYPE_OF_KIND,
  type Candidate,
  type KeywordInjection,
  type MeasuredEntity,
  type QuerySlot,
  type RankedType,
  type RetrievalType,
} from '@/lib/retrieval'
import { buildEntityViews, ENTITY_STATUSES } from '@/lib/world'

import { assertRankerParams, RankerParamsError } from './validate'
import { vectorFromBase64 } from './vector-codec'

type CaptureRow = ProbeCapturePayload['pools'][RetrievalType][number]

const REPLAY_CHAPTER = 'ch_replay'

// The stack's length varies per turn, and a slot list disagreeing with the one
// production blended re-scores every row and reports it as a ranking result.
const capturedSlots = (payload: ProbeCapturePayload): QuerySlot[] =>
  payload.queries.map((q) => {
    const slot: QuerySlot | undefined = QUERY_SLOT_OF_SOURCE[q.source]
    // Defaulting would blend the row under a weight the pass never spent.
    if (slot === undefined) throw new Error(`capture query carries unknown source ${q.source}`)
    return slot
  })

const entryIdOf = (row: CaptureRow): string => `entry_${row.target_id}`

// No row has a view behind it, so every kind reads its empty one.
const NO_VIEWS = buildEntityViews([], { sceneEntities: [], currentLocationId: null })

// A capture stores the measured text, not the entity it was measured from. Replay re-ranks and
// never renders, so a seated entity row carries this placeholder in place of its view.
const unrenderedEntity = (
  id: string,
  name: string,
  kind: Entity['kind'],
  status: Entity['status'],
): MeasuredEntity => ({ ...NO_VIEWS.kinded(id, kind), name, description: null, status })

const isOneOf = <T extends string>(values: readonly T[], value: unknown): value is T =>
  (values as readonly unknown[]).includes(value)

// A decoded payload is a cast over JSON.parse: a missing or foreign field arrives as a real value.
const entityOf = (r: Extract<CaptureRow, { target_kind: 'entity' }>): MeasuredEntity => {
  if (!isOneOf(entities.kind.enumValues, r.entity_kind)) {
    throw new Error(`capture row ${r.target_id} carries no entity_kind`)
  }
  if (!isOneOf(ENTITY_STATUSES, r.status)) {
    throw new Error(`capture row ${r.target_id} carries no entity status`)
  }
  return unrenderedEntity(r.target_id, r.display_name, r.entity_kind, r.status)
}

function vectorOf(row: CaptureRow): Float32Array {
  // Else it surfaces as a cosine dimension mismatch naming neither row, or as nothing at all
  // in a pool of one, where MMR takes no pairwise similarity.
  if (!row.vector) throw new Error(`capture row ${row.target_id} carries no vector`)
  try {
    return vectorFromBase64(row.vector)
  } catch (cause) {
    throw new Error(`capture row ${row.target_id} carries an unreadable vector`, { cause })
  }
}

export type ReplayOptions = {
  /**
   * Prices a row the captured params pre-filtered and the replayed params
   * promoted into the kept set. Its pool row stores neither text nor cost (a
   * cut keyword match's cost is in `keyword_injections`, which isn't read for
   * it); the default refuses the run rather than seating it at bare
   * type-overhead.
   */
  countTokens?: (text: string) => number
}

const refusePromotedRow = (): number => {
  throw new Error(
    'replay: the params promoted a row the capture pre-filtered, which stores no text or token cost',
  )
}

/**
 * Re-runs the production ranker over a captured pool. Deep captures only:
 * `mmrRank` takes a pairwise cosine over every kept row, and light mode stores
 * no vectors, so a light capture cannot reach MMR at all.
 */
export function replayType(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  options: ReplayOptions = {},
): RankedType {
  if (payload.capture_mode !== 'deep') {
    throw new Error(`replayType needs a deep capture, got ${payload.capture_mode}`)
  }
  // A failed pass captured whatever it reached, so its pools are truncated at
  // the failure point rather than empty. Re-ranking them returns a selection the
  // pass never made, which reads as a result (probe.md → Failed captures).
  if (payload.failure_reason !== null) {
    throw new Error(`replayType cannot simulate a failed capture (${payload.failure_reason})`)
  }
  // A simulator retunes the snapshot after decodeCapture validated it, so the
  // guard has to run here too, not only at the read boundary.
  assertRankerParams(payload.params.ranker)
  const budget = payload.params.retrievalBudgets[type]
  // Decode leaves the budgets unproven, and a caller may retune one: a NaN seats every row the
  // threshold lets through and a negative value drops them as candidate_too_large, with no error,
  // which reads as a ranking result.
  if (!Number.isFinite(budget) || budget < 0) {
    throw new RankerParamsError(
      `retrievalBudgets.${type}`,
      `must be a finite non-negative number, got ${budget}`,
    )
  }
  const rows = payload.pools[type]

  // chapter_boost_applied is captured as a boolean, but score() re-derives it from
  // (occurredAtEntryId ∈ boostedEntryIds). Every row gets a synthetic entry id and
  // only the boosted ones enter the range, so the range alone carries the flag and
  // the capture has to store neither the entry id nor the chapter's span.
  const chapterRanges = new Map([
    [REPLAY_CHAPTER, new Set(rows.filter((r) => r.chapter_boost_applied).map(entryIdOf))],
  ])

  let dimension: number | null = null
  const pool = rows.map((r): Candidate => {
    const vector = vectorOf(r)
    dimension ??= vector.length
    // The capture stores no dimension, so the first row's is the measure: cosine names no row.
    if (vector.length !== dimension)
      throw new Error(`capture row ${r.target_id} carries a vector of another length`)
    const base = {
      id: r.target_id,
      displayName: r.display_name,
      // Null only on a pre-filtered row, which the captured params never costed.
      renderedText: r.display_text ?? '',
      sims: [...r.sims],
      vector,
      chaptersOld: r.chapters_old,
      pinSignal: r.pin_signal,
      // score() reads only `.length > 0`, so a marker reproduces the boost exactly.
      keywordHits: r.kw_boost_value > 0 ? ['·'] : [],
      embeddingStale: r.embedding_stale,
    }
    switch (r.target_kind) {
      case 'entity':
        return { ...base, kind: 'entity', entity: entityOf(r) }
      case 'lore':
        return { ...base, kind: 'lore' }
      case 'thread':
        if (!isOneOf(THREAD_STATUSES, r.status)) {
          throw new Error(`capture row ${r.target_id} carries no thread status`)
        }
        return { ...base, kind: 'thread', status: r.status }
      case 'chapter':
        if (typeof r.chapter_number !== 'number') {
          throw new Error(`capture row ${r.target_id} carries no chapter_number`)
        }
        return { ...base, kind: 'chapter', chapterNumber: r.chapter_number }
      case 'happening':
        // Not defaulted: `false` would silently re-score the row as decaying and pinnable.
        if (r.common_knowledge === undefined) {
          throw new Error(`capture row ${r.target_id} carries no common_knowledge`)
        }
        return {
          ...base,
          kind: 'happening',
          commonKnowledge: r.common_knowledge,
          occurredAtEntryId: entryIdOf(r),
          awarenessIds: [],
        }
    }
  })

  // Seats aren't simulated (probe.md), but their spent budget is not optional: without
  // it, ranked rows silently fill budget the real pass already spent. `renderedText` is
  // empty; nothing re-costs or renders a seat. Only entities and lore carry injections.
  const keywordInjected: KeywordInjection[] = payload.keyword_injections
    .filter((i) => TYPE_OF_KIND[i.target_kind] === type)
    .map((i) => {
      const shared = { id: i.target_id, displayName: i.display_name, renderedText: '' }
      return {
        row:
          i.target_kind === 'entity'
            ? {
                kind: 'entity' as const,
                ...shared,
                entity: unrenderedEntity(i.target_id, i.display_name, 'character', 'active'),
              }
            : { kind: 'lore' as const, ...shared },
        terms: i.terms,
        priority: i.priority,
        tokensEstimated: i.tokens_estimated,
        seated: i.seated,
      }
    })

  return rankPerType(pool, type, budget, {
    keywordInjected,
    params: payload.params.ranker,
    querySlots: capturedSlots(payload),
    chapterRanges,
    matchedChapterIds: new Set([REPLAY_CHAPTER]),
    countTokens: options.countTokens ?? refusePromotedRow,
    capturedTokens: new Map(
      rows.flatMap((r) =>
        r.tokens_estimated === null ? [] : [[r.target_id, r.tokens_estimated] as const],
      ),
    ),
  })
}
