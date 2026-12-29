import {
  CAPTURE_FAILURE_STAGES,
  type Entity,
  type ProbeCapturePayload,
  type StructuralFloorRow,
  type StructuralFloorSource,
  type ThreadStatus,
} from '@/lib/db'
import { RETRIEVAL_TYPES, TYPE_OF_KIND, type RetrievalType } from '@/lib/retrieval'

import { floorKey } from './expanded'
import { storedFigure } from './figure'
import { matchesOfType } from './funnel'
import { rankedTypes } from './ranked'
import { orderRows, rowKeysOf, rowsOf, shown, type ScoreRow } from './score-rows'
import type { SimulatedOutcome } from '../simulate/outcome'

export type FloorRowView = {
  key: string
  name: string
  tokens: number
  tag: 'held' | 'loose' | 'entity' | 'lore' | 'thread' | null
}

export type FloorGroup =
  | { id: 'buffer'; tokens: number }
  | { id: 'current_location'; name: string; tokens: number }
  | {
      id: 'scene_entity' | 'scene_faction' | 'items' | 'active_thread' | 'always'
      /** For `view.expanded`. */
      key: string
      tokens: number
      count: number
      /** `items` only. */
      held?: number
      loose?: number
      rows: readonly FloorRowView[]
    }

export type RetrievedWhat =
  | { kind: 'entity'; entityKind: Entity['kind']; status: Entity['status'] }
  | { kind: 'lore'; priority: number }
  | { kind: 'thread'; status: ThreadStatus }
  | { kind: 'chapter'; number: number }
  | { kind: 'happening' }

/** The simulator gave it no result. */
type RefusedType = {
  type: RetrievalType
  refused: true
  tokensUsed: null
  budget: null
  keywordTokens: 0
  rows: readonly []
}

type SeatedType = {
  type: RetrievalType
  refused: false
  /** Can be null, as `budget` can, where the capture was written under a bad budget. */
  tokensUsed: number | null
  budget: number | null
  /** The seated keyword matches' part of `tokensUsed`. */
  keywordTokens: number
  /** Seated by the ranker, in rank order; a keyword match is not among them. */
  rows: readonly { key: string; name: string; what: RetrievedWhat; tokens: number }[]
}

export type RetrievedType = RefusedType | SeatedType

export type SelectedModel = {
  /** Null, as `retrieved` is, when a type's figure is: a sum never leaves one out. */
  total: number | null
  alwaysSent: number
  /** False where the pass failed before the floor stood: `alwaysSent` is then no whole total. */
  floorBuilt: boolean
  retrieved: number | null
  failed: boolean
  anyRanked: boolean
  floor: readonly FloorGroup[]
  keyword: readonly {
    key: string
    name: string
    kind: 'entity' | 'lore'
    terms: readonly string[]
    tokens: number
  }[]
  types: readonly RetrievedType[]
}

export type TypeSeats = {
  rows: readonly ScoreRow[]
  funnel: ProbeCapturePayload['funnels'][RetrievalType]
}

/** `'refused'`: the simulator gave this type no result. */
export type SeatsOf = TypeSeats | 'refused'

function seatsOfType({ result }: SimulatedOutcome, type: RetrievalType): SeatsOf {
  const under = result.types[type]
  return under.status === 'refused' ? 'refused' : under
}

export const seatsUnder = (outcome: SimulatedOutcome): Record<RetrievalType, SeatsOf> => ({
  entities: seatsOfType(outcome, 'entities'),
  lore: seatsOfType(outcome, 'lore'),
  happenings: seatsOfType(outcome, 'happenings'),
  threads: seatsOfType(outcome, 'threads'),
  chapters: seatsOfType(outcome, 'chapters'),
})

const seatsAtCapture = (
  { pools, funnels }: ProbeCapturePayload,
  type: RetrievalType,
): TypeSeats => ({
  rows: rowsOf(pools[type]),
  funnel: funnels[type],
})

export const capturedSeats = (payload: ProbeCapturePayload): Record<RetrievalType, TypeSeats> => ({
  entities: seatsAtCapture(payload, 'entities'),
  lore: seatsAtCapture(payload, 'lore'),
  happenings: seatsAtCapture(payload, 'happenings'),
  threads: seatsAtCapture(payload, 'threads'),
  chapters: seatsAtCapture(payload, 'chapters'),
})

type OpenGroup = Extract<FloorGroup, { rows: readonly FloorRowView[] }>

const sumTokens = (rows: readonly { tokens: number }[]): number =>
  rows.reduce((total, row) => total + row.tokens, 0)

function tagOf(row: StructuralFloorRow): FloorRowView['tag'] {
  switch (row.source) {
    case 'held_item':
      return 'held'
    case 'loose_item':
      return 'loose'
    case 'always':
      return row.target_kind
    default:
      return null
  }
}

/** The sources in the order given, each in capture order. */
function rowsFrom(
  floor: readonly StructuralFloorRow[],
  ...sources: readonly StructuralFloorSource[]
): FloorRowView[] {
  return sources.flatMap((source) =>
    floor.flatMap((row, index) =>
      row.source === source
        ? [
            {
              // Its place too: a damaged capture can repeat an id.
              key: `${row.target_id}:${index}`,
              name: row.display_name,
              tokens: row.tokens,
              tag: tagOf(row),
            },
          ]
        : [],
    ),
  )
}

/** Empty for a group with no row, which isn't drawn. */
function openGroup(id: OpenGroup['id'], rows: readonly FloorRowView[]): OpenGroup[] {
  if (rows.length === 0) return []
  const group = { id, key: floorKey(id), tokens: sumTokens(rows), count: rows.length, rows }
  if (id !== 'items') return [group]
  const held = rows.filter((row) => row.tag === 'held').length
  return [{ ...group, held, loose: rows.length - held }]
}

/** memory-probe.md → Selected tab fixes the order; the payload has the location before factions. */
function floorGroups(payload: ProbeCapturePayload): FloorGroup[] {
  const { structural_floor: floor, prompt_buffer_tokens: buffer } = payload
  const location = floor.find((row) => row.source === 'current_location')
  // A pass that failed before its reads has no buffer figure, only the 0 that stands for one.
  const bufferUnread = buffer === 0 && payload.failure_reason !== null
  return [
    ...(bufferUnread ? [] : [{ id: 'buffer', tokens: buffer } as const]),
    ...openGroup('scene_entity', rowsFrom(floor, 'scene_entity')),
    ...openGroup('scene_faction', rowsFrom(floor, 'scene_faction')),
    ...(location === undefined
      ? []
      : [
          {
            id: 'current_location',
            name: location.display_name,
            tokens: location.tokens,
          } as const,
        ]),
    ...openGroup('items', rowsFrom(floor, 'held_item', 'loose_item')),
    ...openGroup('active_thread', rowsFrom(floor, 'active_thread')),
    ...openGroup('always', rowsFrom(floor, 'always')),
  ]
}

/** A floor with no row, as a new story's can be, was built if the pass got past its stage. */
function floorBuiltIn({
  structural_floor: floor,
  failure_stage: stage,
}: ProbeCapturePayload): boolean {
  if (stage === null || floor.length > 0) return true
  return CAPTURE_FAILURE_STAGES.indexOf(stage) > CAPTURE_FAILURE_STAGES.indexOf('floor_queries')
}

/** What a row is, beside its name. */
export function whatOf({ captured }: ScoreRow): RetrievedWhat {
  switch (captured.target_kind) {
    case 'entity':
      return { kind: 'entity', entityKind: captured.entity_kind, status: captured.status }
    case 'lore':
      // Rounded: a priority of 29 is stored as 0.29, and 0.29 * 100 falls short of 29.
      return { kind: 'lore', priority: Math.round(captured.pin_signal * 100) }
    case 'happening':
      return { kind: 'happening' }
    case 'thread':
      return { kind: 'thread', status: captured.status }
    case 'chapter':
      return { kind: 'chapter', number: captured.chapter_number }
  }
}

const tokensUsedBy = (seats: SeatsOf): number | null =>
  seats === 'refused' ? null : storedFigure(seats.funnel.tokens_used)

function retrievedType(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  seats: SeatsOf,
): RetrievedType {
  if (seats === 'refused') {
    return { type, refused: true, tokensUsed: null, budget: null, keywordTokens: 0, rows: [] }
  }
  const { rows, funnel } = seats
  const keys = rowKeysOf(rows)
  const seatedMatches = matchesOfType(payload, type).filter((match) => match.seated)
  return {
    type,
    refused: false,
    tokensUsed: tokensUsedBy(seats),
    budget: storedFigure(funnel.type_budget),
    keywordTokens: seatedMatches.reduce((total, match) => total + match.tokens_estimated, 0),
    rows: orderRows(rows)
      .filter((row) => shown(row).drop_reason === 'not_dropped')
      .map((row) => ({
        key: keys.get(row) ?? row.captured.target_id,
        name: row.captured.display_name,
        what: whatOf(row),
        tokens: row.captured.tokens_estimated ?? 0,
      })),
  }
}

/**
 * What went into the prompt, in injection order. `seats` stand in for the captured rows and funnels;
 * a type's keyword matches stay the capture's, unless it was refused.
 */
export function selectedModel(
  payload: ProbeCapturePayload,
  seats: Readonly<Record<RetrievalType, SeatsOf>> = capturedSeats(payload),
): SelectedModel {
  const ranked = rankedTypes(payload)
  const alwaysSent = payload.prompt_buffer_tokens + sumTokens(payload.structural_floor)
  const retrieved = RETRIEVAL_TYPES.reduce<number | null>((total, type) => {
    const used = tokensUsedBy(seats[type])
    return total === null || used === null ? null : total + used
  }, 0)
  return {
    total: retrieved === null ? null : alwaysSent + retrieved,
    alwaysSent,
    floorBuilt: floorBuiltIn(payload),
    retrieved,
    failed: payload.failure_reason !== null,
    anyRanked: ranked.size > 0,
    floor: floorGroups(payload),
    keyword: payload.keyword_injections.flatMap((match, index) =>
      match.seated && seats[TYPE_OF_KIND[match.target_kind]] !== 'refused'
        ? [
            {
              key: `${match.target_id}:${index}`,
              name: match.display_name,
              kind: match.target_kind,
              terms: match.terms,
              tokens: match.tokens_estimated,
            },
          ]
        : [],
    ),
    // Their declared order is the prompt's (lib/prompts/bundled/memory-blocks.ts).
    types: RETRIEVAL_TYPES.filter((type) => ranked.has(type)).map((type) =>
      retrievedType(payload, type, seats[type]),
    ),
  }
}
