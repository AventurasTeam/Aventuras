import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import { classifyQueryRedundancy, REDUNDANCY_WARN_MIN_K } from '@/lib/probe'
import {
  MAX_EMITTED_QUERIES,
  QUERY_SLOT_OF_SOURCE,
  REDUNDANCY_K,
  RETRIEVAL_TYPES,
} from '@/lib/retrieval'

import { rankedTypes } from './ranked'
import { formatScore } from '../../format'

export type BestMatch =
  | { kind: 'match'; similarity: number; name: string }
  | { kind: 'none' }
  | { kind: 'nothingToRank' }
  | { kind: 'notCaptured' }

/** `text` holds no glyph: the view draws the `⚠` for `warning` and the danger mark for `danger`. */
export type RedundancyLine = { tone: 'muted' | 'warning' | 'danger'; text: string }

export type FixedBlock = {
  slot: 'action' | 'digest' | 'summary'
  /** The slot's words alone: the view puts its `Q1` before them. */
  heading: string
} & (
  | {
      state: 'live'
      text: string
      tokens: number
      best: BestMatch
      note: string | null
      redundancy: RedundancyLine | null
    }
  // A slot with no text can still hold a stray metric, which has to show.
  | { state: 'absent' | 'notBuilt'; redundancy: RedundancyLine | null }
)

export type EmittedBlock = {
  heading: string
  state: 'live' | 'absent' | 'notBuilt'
  count: number
  max: number
  tokens: number
  queries: readonly {
    /** Its number among the emitted, from 1. */
    ordinal: number
    /** Its place in the stored list, which is its place in a row's `sims`. */
    index: number
    text: string
    tokens: number
    best: BestMatch
    redundancy: RedundancyLine | null
  }[]
}

export type QueriesModel = {
  fixed: readonly [FixedBlock, FixedBlock, FixedBlock]
  emitted: EmittedBlock
  /** `notBuilt`: the pass failed before the scan text was read. */
  scan: { state: 'present'; text: string } | { state: 'absent' | 'notBuilt' }
}

type CaptureQuery = ProbeCapturePayload['queries'][number]
/**
 * How far the queries had got: not built yet, not searched yet, or searched, though perhaps not yet
 * against happenings, which wait for the chapter rank.
 */
type Reached = 'unbuilt' | 'unsearched' | 'searched'

const REACHED_AT = {
  resolve: 'unbuilt',
  pre_read: 'unbuilt',
  sync: 'unbuilt',
  source_load: 'unbuilt',
  floor_queries: 'unbuilt',
  query_embed: 'unsearched',
  knn: 'unsearched',
  rank_chapters: 'searched',
  happenings_pool: 'searched',
  rank_all: 'searched',
} as const satisfies Record<CaptureFailureStage, Reached>

const reachedBy = ({ failure_stage: stage }: ProbeCapturePayload): Reached =>
  stage === null ? 'searched' : REACHED_AT[stage]

/** A failed pass stores the pools it ranked and no other, so a best over those would mislead. */
const holdsEveryPool = (payload: ProbeCapturePayload): boolean =>
  rankedTypes(payload).size === RETRIEVAL_TYPES.length

/** The largest similarity in any pool, a tie going to the earlier type and then the earlier row. */
function bestMatchOf(payload: ProbeCapturePayload, index: number): BestMatch {
  if (!holdsEveryPool(payload)) return { kind: 'notCaptured' }
  // From none, not from 0: every similarity can be negative.
  let best: Extract<BestMatch, { kind: 'match' }> | null = null
  let rows = 0
  for (const type of RETRIEVAL_TYPES) {
    for (const candidate of payload.pools[type]) {
      rows += 1
      const similarity = candidate.sims[index]
      if (similarity === null) continue
      if (best === null || similarity > best.similarity) {
        best = { kind: 'match', similarity, name: candidate.display_name }
      }
    }
  }
  if (best !== null) return best
  return rows === 0 ? { kind: 'nothingToRank' } : { kind: 'none' }
}

/** `k` is the captured cut, which a small corpus leaves under REDUNDANCY_K. */
const figuresOf = ({ ratio, matched, k }: { ratio: number; matched: number; k: number }) => ({
  ratio: formatScore(ratio),
  matched,
  k,
})

/** memory-probe.md → Classification and rendering; null for a fixed slot with no stray metric. */
function redundancyLine(
  query: CaptureQuery,
  heading: string,
  reached: Reached,
): RedundancyLine | null {
  const found = classifyQueryRedundancy(query)
  switch (found.kind) {
    case 'absent':
      if (found.reason === 'fixed_slot') return null
      return {
        tone: 'muted',
        text:
          reached === 'searched'
            ? t('diagnostics:probe.sections.queries.redundancy.noHits')
            : t('diagnostics:probe.sections.queries.redundancy.failedEarly'),
      }
    case 'ok':
      return {
        tone: 'muted',
        text: t('diagnostics:probe.sections.queries.redundancy.ok', figuresOf(found)),
      }
    case 'small_corpus':
      return {
        tone: 'muted',
        text: t('diagnostics:probe.sections.queries.redundancy.smallCorpus', {
          ...figuresOf(found),
          least: REDUNDANCY_WARN_MIN_K,
        }),
      }
    case 'warn':
      return {
        tone: 'warning',
        text: t('diagnostics:probe.sections.queries.redundancy.warn', figuresOf(found)),
      }
    case 'invalid': {
      // As stored, `null` included: rounding or a count would dress a bad value up as a good one.
      const raw = { redundancy: String(found.redundancy), k: String(found.redundancyK) }
      if (found.reason === 'fixed_slot_metric') {
        return {
          tone: 'danger',
          text: t('diagnostics:probe.sections.queries.redundancy.fixedSlot', {
            slot: heading,
            ...raw,
          }),
        }
      }
      const reason = t(`diagnostics:probe.sections.queries.redundancy.reasons.${found.reason}`, {
        most: REDUNDANCY_K,
      })
      return {
        tone: 'danger',
        text: t('diagnostics:probe.sections.queries.redundancy.outOfRange', { ...raw, reason }),
      }
    }
  }
}

function fixedBlock(payload: ProbeCapturePayload, slot: FixedBlock['slot']): FixedBlock {
  const heading = t(`diagnostics:probe.sections.queries.headings.${slot}`)
  const reached = reachedBy(payload)
  const index = payload.queries.findIndex((query) => QUERY_SLOT_OF_SOURCE[query.source] === slot)
  const query = index === -1 ? undefined : payload.queries[index]
  const redundancy = query === undefined ? null : redundancyLine(query, heading, reached)
  if (query === undefined || query.text === '') {
    return { slot, heading, state: reached === 'unbuilt' ? 'notBuilt' : 'absent', redundancy }
  }
  return {
    slot,
    heading,
    state: 'live',
    text: query.text,
    tokens: query.token_count,
    best: bestMatchOf(payload, index),
    // No field records which parts fed the digest, so it gets no such note.
    note: slot === 'summary' ? t('diagnostics:probe.sections.queries.fromPreviousReply') : null,
    redundancy,
  }
}

/** Read before the pass, after the buffer: a failure by then can leave it unread. */
function scanOf({
  scan_text: text,
  failure_stage: stage,
}: ProbeCapturePayload): QueriesModel['scan'] {
  if (text !== '') return { state: 'present', text }
  return { state: stage === 'resolve' || stage === 'pre_read' ? 'notBuilt' : 'absent' }
}

function emittedBlock(payload: ProbeCapturePayload): EmittedBlock {
  const heading = t('diagnostics:probe.sections.queries.headings.emitted')
  const reached = reachedBy(payload)
  const stored = payload.queries.flatMap((query, index) =>
    query.source === 'classifier_emitted' ? [{ query, index }] : [],
  )
  const empty = reached === 'unbuilt' ? 'notBuilt' : 'absent'
  return {
    heading,
    state: stored.length > 0 ? 'live' : empty,
    count: stored.length,
    max: MAX_EMITTED_QUERIES,
    tokens: stored.reduce((total, { query }) => total + query.token_count, 0),
    queries: stored.map(({ query, index }, at) => ({
      ordinal: at + 1,
      index,
      text: query.text,
      tokens: query.token_count,
      best: bestMatchOf(payload, index),
      redundancy: redundancyLine(query, heading, reached),
    })),
  }
}

/** What the turn asked retrieval for, slot by slot, and the text its keywords were matched in. */
export function queriesModel(payload: ProbeCapturePayload): QueriesModel {
  return {
    fixed: [
      fixedBlock(payload, 'action'),
      fixedBlock(payload, 'digest'),
      fixedBlock(payload, 'summary'),
    ],
    emitted: emittedBlock(payload),
    scan: scanOf(payload),
  }
}
