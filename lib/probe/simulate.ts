import type {
  CaptureCandidate,
  CaptureKeywordInjection,
  DropReason,
  ProbeCapturePayload,
} from '@/lib/db'
import {
  RETRIEVAL_TYPES,
  TYPE_OF_KIND,
  walkBudget,
  type QueryWeights,
  type RankedType,
  type RankerParams,
  type RetrievalType,
  type WalkRow,
} from '@/lib/retrieval'

import { replayType } from './replay'
import { assertRankerParams, RankerParamsError } from './validate'

/** Overrides merged per leaf over the captured params; an undefined leaf keeps the captured value. */
export type SimulationEdit = {
  budgets?: Partial<Record<RetrievalType, number>>
  ranker?: {
    weights?: Partial<QueryWeights>
    lambda?: Partial<Record<RetrievalType, number>>
    pinBoost?: Partial<Record<RetrievalType, number>>
    lambdaDiv?: number
    kwBoost?: number
    tauRevive?: number
    minScoreThreshold?: number
    chapterBoost?: number
  }
}

export type SimulatedValues = Pick<
  CaptureCandidate,
  | 'sim_blend'
  | 'recency_factor'
  | 'kw_boost_value'
  | 'bypass_triggered'
  | 'final_score'
  | 'mmr_score'
  | 'mmr_rank'
  | 'selected'
  | 'drop_reason'
>

export type SimulatedRow = {
  captured: CaptureCandidate
  simulated: SimulatedValues
  /** 'seated' = dropped before, seated now; 'dropped' = the reverse; null = unchanged. */
  selectionFlip: 'seated' | 'dropped' | null
  /** Any of sim_blend, recency_factor, kw_boost_value, final_score, mmr_score differs. */
  scoreMoved: boolean
  dropReasonChanged: boolean
  bypassChanged: boolean
}

export type SimulatedSeat = {
  via: 'keyword' | 'ranked'
  target_kind: CaptureCandidate['target_kind']
  target_id: string
  display_name: string
}

export type UnfaithfulReason = 'keyword-seats' | 'chapter-boost'

export type TypeSimulation = {
  status: 'simulated'
  selection: SimulatedSeat[]
  funnel: ProbeCapturePayload['funnels'][RetrievalType]
  rows: SimulatedRow[]
} & ({ faithful: true } | { faithful: false; reason: UnfaithfulReason })

export type TypeRefusal = { status: 'refused'; reason: 'pre-filtered-row' }

export type SimulationResult = {
  mode: ProbeCapturePayload['capture_mode']
  types: Record<RetrievalType, TypeSimulation | TypeRefusal>
}

export type SimulationRefusal = 'failed-capture' | 'out-of-range' | 'light-capture-edit'

export class SimulationRefusedError extends Error {
  readonly refusal: SimulationRefusal
  /** The offending field's dotted path; null for failed-capture. */
  readonly field: string | null

  constructor(refusal: SimulationRefusal, field: string | null, message: string) {
    super(message)
    this.name = 'SimulationRefusedError'
    this.refusal = refusal
    this.field = field
  }
}

type RankerEdit = NonNullable<SimulationEdit['ranker']>
type ScalarLeaf = Exclude<keyof RankerEdit, 'weights' | 'lambda' | 'pinBoost'>

// Records, not lists: a leaf added to QueryWeights or to the edit fails to compile here
// instead of slipping past the light refusal.
const WEIGHT_LEAVES: Record<keyof QueryWeights, true> = {
  action: true,
  digest: true,
  summary: true,
  direct: true,
}
const SCALAR_LEAVES: Record<ScalarLeaf, true> = {
  lambdaDiv: true,
  kwBoost: true,
  tauRevive: true,
  minScoreThreshold: true,
  chapterBoost: true,
}
const leafNames = <K extends string>(leaves: Record<K, true>): K[] => Object.keys(leaves) as K[]

/** Dotted paths under `params` whose edited value differs from the captured one. */
function editedLeaves(payload: ProbeCapturePayload, edit: SimulationEdit): Set<string> {
  const edited = new Set<string>()
  // Absent or equal to the captured value is no edit, so restating a value refuses and marks nothing.
  const compare = (path: string, value: number | undefined, captured: number): void => {
    if (value !== undefined && value !== captured) edited.add(path)
  }
  const { ranker, retrievalBudgets } = payload.params
  const over: RankerEdit = edit.ranker ?? {}
  for (const type of RETRIEVAL_TYPES) {
    compare(`retrievalBudgets.${type}`, edit.budgets?.[type], retrievalBudgets[type])
    compare(`ranker.lambda.${type}`, over.lambda?.[type], ranker.lambda[type])
    compare(`ranker.pinBoost.${type}`, over.pinBoost?.[type], ranker.pinBoost[type])
  }
  for (const key of leafNames(WEIGHT_LEAVES))
    compare(`ranker.weights.${key}`, over.weights?.[key], ranker.weights[key])
  for (const key of leafNames(SCALAR_LEAVES)) compare(`ranker.${key}`, over[key], ranker[key])
  return edited
}

function refuseUnsimulatable(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<string>,
  ranker: RankerParams,
  budgets: Readonly<Record<RetrievalType, number>>,
): void {
  try {
    assertRankerParams(ranker)
  } catch (error) {
    if (!(error instanceof RankerParamsError)) throw error
    throw new SimulationRefusedError('out-of-range', `ranker.${error.field}`, error.message)
  }
  for (const type of RETRIEVAL_TYPES) {
    const budget = budgets[type]
    if (!(Number.isFinite(budget) && budget >= 0)) {
      throw new SimulationRefusedError(
        'out-of-range',
        `retrievalBudgets.${type}`,
        `budget ${type} must be a finite non-negative number, got ${budget}`,
      )
    }
  }
  if (payload.capture_mode !== 'light') return
  // Every ranker leaf but the threshold moves MMR's pick order, which needs deep's vectors.
  const field = [...leaves].find(
    (leaf) => leaf.startsWith('ranker.') && leaf !== 'ranker.minScoreThreshold',
  )
  if (field !== undefined) {
    throw new SimulationRefusedError(
      'light-capture-edit',
      field,
      `${field} needs a deep capture: a light one stores no vectors for MMR to re-rank with`,
    )
  }
}

type ProvenRow = { row: CaptureCandidate; walkRow: WalkRow }

const SCORE_FIELDS = [
  'sim_blend',
  'recency_factor',
  'kw_boost_value',
  'final_score',
  'mmr_score',
] as const satisfies readonly (keyof SimulatedValues)[]

// Over the captured record's own keys, so an edit cannot introduce a key the capture lacks.
function mergeLeaves<K extends string>(
  captured: Readonly<Record<K, number>>,
  edit: Partial<Record<K, number>> | undefined,
): Record<K, number> {
  const merged = {} as Record<K, number>
  for (const key of Object.keys(captured) as K[]) merged[key] = edit?.[key] ?? captured[key]
  return merged
}

function mergeParams(captured: RankerParams, edit: SimulationEdit['ranker'] = {}): RankerParams {
  return {
    ...captured,
    weights: mergeLeaves<keyof QueryWeights>(captured.weights, edit.weights),
    lambda: mergeLeaves<RetrievalType>(captured.lambda, edit.lambda),
    pinBoost: mergeLeaves<RetrievalType>(captured.pinBoost, edit.pinBoost),
    lambdaDiv: edit.lambdaDiv ?? captured.lambdaDiv,
    kwBoost: edit.kwBoost ?? captured.kwBoost,
    tauRevive: edit.tauRevive ?? captured.tauRevive,
    minScoreThreshold: edit.minScoreThreshold ?? captured.minScoreThreshold,
    chapterBoost: edit.chapterBoost ?? captured.chapterBoost,
  }
}

const seatsOf = (payload: ProbeCapturePayload, type: RetrievalType): CaptureKeywordInjection[] =>
  payload.keyword_injections.filter((i) => i.seated && TYPE_OF_KIND[i.target_kind] === type)

const seatOf = (
  via: SimulatedSeat['via'],
  row: Pick<CaptureCandidate, 'target_kind' | 'target_id' | 'display_name'>,
): SimulatedSeat => ({
  via,
  target_kind: row.target_kind,
  target_id: row.target_id,
  display_name: row.display_name,
})

function rowOf(captured: CaptureCandidate, simulated: SimulatedValues): SimulatedRow {
  return {
    captured,
    simulated,
    selectionFlip:
      captured.selected === simulated.selected ? null : simulated.selected ? 'seated' : 'dropped',
    scoreMoved: SCORE_FIELDS.some((field) => captured[field] !== simulated[field]),
    dropReasonChanged: captured.drop_reason !== simulated.drop_reason,
    bypassChanged: captured.bypass_triggered !== simulated.bypass_triggered,
  }
}

function simulation(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  rows: SimulatedRow[],
  budget: number,
  tokensUsed: number,
): TypeSimulation {
  const ranked = rows
    .flatMap((r) =>
      r.simulated.selected && r.simulated.mmr_rank !== null
        ? [{ rank: r.simulated.mmr_rank, row: r.captured }]
        : [],
    )
    .sort((a, b) => a.rank - b.rank)
  const selection = [
    ...seatsOf(payload, type).map((i) => seatOf('keyword', i)),
    ...ranked.map(({ row }) => seatOf('ranked', row)),
  ]
  const { pool_size, pre_filtered_size } = payload.funnels[type]
  return {
    status: 'simulated',
    faithful: true,
    selection,
    funnel: {
      pool_size,
      pre_filtered_size,
      selected_count: selection.length,
      tokens_used: tokensUsed,
      type_budget: budget,
    },
    rows,
  }
}

// Proved, not trusted: a corrupt capture fails here instead of walking to a plausible selection.
function rankOrder(payload: ProbeCapturePayload, type: RetrievalType): ProvenRow[] {
  const pool = payload.pools[type]
  const ranked: CaptureCandidate[] = []
  for (const row of pool) {
    const at = `capture ${type} row ${row.target_id}`
    // Every row's flag, not just a ranked one's: the flips and the chapter set both read it.
    if (typeof row.selected !== 'boolean') throw new Error(`${at} carries no selected flag`)
    if (row.mmr_rank !== null) {
      ranked.push(row)
    } else if (row.tokens_estimated != null) {
      // An edit that promotes the row would seat it at this cost instead of refusing.
      throw new Error(`${at} is pre-filtered but carries tokens_estimated ${row.tokens_estimated}`)
    }
  }
  // A last-ranked row that lost its rank leaves the others contiguous, and a lost pre-filtered row
  // leaves no gap at all; only the funnel tells.
  const { pool_size: counted, pre_filtered_size: kept } = payload.funnels[type]
  if (ranked.length !== kept) {
    throw new Error(`capture ${type} ranks ${ranked.length} rows, but its funnel kept ${kept}`)
  }
  if (pool.length !== counted) {
    throw new Error(`capture ${type} holds ${pool.length} rows, but its funnel counted ${counted}`)
  }
  const byRank: (ProvenRow | undefined)[] = ranked.map(() => undefined)
  for (const row of ranked) {
    const at = `capture ${type} row ${row.target_id}`
    const rank = row.mmr_rank
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank < 0 || rank >= ranked.length) {
      throw new Error(`${at} carries mmr_rank ${rank}, outside 0..${ranked.length - 1}`)
    }
    const held = byRank[rank]
    if (held !== undefined) {
      throw new Error(`${at} repeats mmr_rank ${rank}, held by ${held.row.target_id}`)
    }
    if (typeof row.mmr_score !== 'number')
      throw new Error(`${at} is ranked but carries no mmr_score`)
    if (typeof row.bypass_triggered !== 'boolean')
      throw new Error(`${at} is ranked but carries no bypass_triggered`)
    if (typeof row.tokens_estimated !== 'number') {
      throw new Error(`${at} is ranked but carries no tokens_estimated`)
    }
    if (!Number.isFinite(row.tokens_estimated) || row.tokens_estimated < 0) {
      throw new Error(
        `${at} carries tokens_estimated ${row.tokens_estimated}, not a finite non-negative cost`,
      )
    }
    byRank[rank] = {
      row,
      walkRow: {
        mmrScore: row.mmr_score,
        bypassTriggered: row.bypass_triggered,
        tokensEstimated: row.tokens_estimated,
      },
    }
  }
  // n distinct ranks inside 0..n-1 fill every slot.
  return byRank as ProvenRow[]
}

function simulateLight(
  payload: ProbeCapturePayload,
  type: RetrievalType,
  budget: number,
  minScoreThreshold: number,
): TypeSimulation {
  const order = rankOrder(payload, type)
  const seatTokens = seatsOf(payload, type).reduce((sum, i) => sum + i.tokens_estimated, 0)
  const walk = walkBudget(
    order.map((p) => p.walkRow),
    budget,
    seatTokens,
    minScoreThreshold,
  )
  const dropReasonOf = new Map<CaptureCandidate, DropReason>(
    order.map((p, i) => [p.row, walk.dropReasons[i]]),
  )
  const rows = payload.pools[type].map((captured) => {
    const dropReason = dropReasonOf.get(captured) ?? 'pre_filtered'
    return rowOf(captured, {
      sim_blend: captured.sim_blend,
      recency_factor: captured.recency_factor,
      kw_boost_value: captured.kw_boost_value,
      bypass_triggered: captured.bypass_triggered,
      final_score: captured.final_score,
      mmr_score: captured.mmr_score,
      mmr_rank: captured.mmr_rank,
      selected: dropReason === 'not_dropped',
      drop_reason: dropReason,
    })
  })
  return simulation(payload, type, rows, budget, budget - walk.remaining)
}

// The one replay throw that means the edit needs text the capture never stored; any other
// throw from the replay means a corrupt capture and propagates.
class PromotedRowError extends Error {}

// replayType prices a kept row only when the capture stored no cost for it. simulateDeep proves
// that every ranked row stores one, which leaves a row the edit lifted out of the pre-filtered tail.
const refusePromotedRow = (): number => {
  throw new PromotedRowError('the edit promoted a row the capture pre-filtered')
}

function replayOrRefuse(copy: ProbeCapturePayload, type: RetrievalType): RankedType | TypeRefusal {
  try {
    return replayType(copy, type, { countTokens: refusePromotedRow })
  } catch (error) {
    if (error instanceof PromotedRowError) return { status: 'refused', reason: 'pre-filtered-row' }
    throw error
  }
}

function simulateDeep(
  payload: ProbeCapturePayload,
  edited: ProbeCapturePayload,
  type: RetrievalType,
): TypeSimulation | TypeRefusal {
  // Proved first, or a ranked row that lost its cost would come back as a promoted one.
  rankOrder(payload, type)
  const replayed = replayOrRefuse(edited, type)
  if ('status' in replayed) return replayed
  const traceById = new Map(replayed.traces.map((t) => [t.id, t]))
  const rows = payload.pools[type].map((captured) => {
    const t = traceById.get(captured.target_id)
    if (t === undefined) {
      throw new Error(`replay traced no row for capture ${type} row ${captured.target_id}`)
    }
    return rowOf(captured, {
      sim_blend: t.simBlend,
      recency_factor: t.recencyFactor,
      kw_boost_value: t.kwBoostValue,
      bypass_triggered: t.bypassTriggered,
      final_score: t.finalScore,
      mmr_score: t.mmrScore,
      mmr_rank: t.mmrRank,
      selected: t.selected,
      drop_reason: t.dropReason,
    })
  })
  return simulation(
    payload,
    type,
    rows,
    edited.params.retrievalBudgets[type],
    replayed.funnel.tokensUsed,
  )
}

const SEAT_TYPES = [
  { type: 'entities', other: 'lore' },
  { type: 'lore', other: 'entities' },
] as const

/**
 * Seat caps are budget shares and seated rows are unscored, so a budget edit can't say who'd sit
 * (probe.md → Edits a capture can't answer exactly). Crossing types needs cascade at depth 2+.
 */
function keywordSeatTypes(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<string>,
): RetrievalType[] {
  const { cascade, cascadeMaxDepth } = payload.params.keywordRetrieval
  const crossesTypes = cascade && cascadeMaxDepth >= 2
  return SEAT_TYPES.flatMap(({ type, other }) => {
    if (!leaves.has(`retrievalBudgets.${type}`)) return []
    if (!payload.keyword_injections.some((row) => TYPE_OF_KIND[row.target_kind] === type)) return []
    return crossesTypes ? [type, other] : [type]
  })
}

// Happenings keep the boost the captured chapter set gave them, on both paths, so a moved set
// leaves them scored against a set the edit doesn't seat.
function chapterSetMoved(
  payload: ProbeCapturePayload,
  chapters: TypeSimulation | TypeRefusal,
): boolean {
  // A refused chapters result has no simulated set, so it can't be shown unmoved.
  if (chapters.status === 'refused') return true
  const captured = new Set(
    payload.pools.chapters.filter((row) => row.selected).map((row) => row.target_id),
  )
  const simulated = new Set(chapters.selection.map((seat) => seat.target_id))
  return simulated.size !== captured.size || [...simulated].some((id) => !captured.has(id))
}

function unfaithfulReasons(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<string>,
  types: SimulationResult['types'],
): Partial<Record<RetrievalType, UnfaithfulReason>> {
  const reasons: Partial<Record<RetrievalType, UnfaithfulReason>> = {}
  for (const type of keywordSeatTypes(payload, leaves)) reasons[type] = 'keyword-seats'
  if (chapterSetMoved(payload, types.chapters)) reasons.happenings = 'chapter-boost'
  return reasons
}

// A marked type keeps the result the engine computed; only its faithful flag changes.
function markUnfaithful(
  types: SimulationResult['types'],
  reasons: Partial<Record<RetrievalType, UnfaithfulReason>>,
): SimulationResult['types'] {
  const marked = { ...types }
  for (const type of RETRIEVAL_TYPES) {
    const result = types[type]
    const reason = reasons[type]
    if (result.status === 'simulated' && reason !== undefined)
      marked[type] = { ...result, faithful: false, reason }
  }
  return marked
}

/**
 * Re-ranks a decoded capture under `edit` (probe.md → Simulator contract). Pure: the payload is
 * read, never written, and the edit merges into a fresh copy of its params.
 */
export function simulateCapture(
  payload: ProbeCapturePayload,
  edit: SimulationEdit,
): SimulationResult {
  // First, before the params are read. A failed pass's pools stop where it failed, so re-ranking
  // them invents a selection.
  if (payload.failure_reason !== null) {
    throw new SimulationRefusedError(
      'failed-capture',
      null,
      `a failed capture (${payload.failure_reason}) cannot be simulated`,
    )
  }
  const ranker = mergeParams(payload.params.ranker, edit.ranker)
  const budgets = mergeLeaves<RetrievalType>(payload.params.retrievalBudgets, edit.budgets)
  const leaves = editedLeaves(payload, edit)
  refuseUnsimulatable(payload, leaves, ranker, budgets)
  const edited: ProbeCapturePayload = {
    ...payload,
    params: { ...payload.params, ranker, retrievalBudgets: budgets },
  }
  const simulateType = (type: RetrievalType): TypeSimulation | TypeRefusal =>
    payload.capture_mode === 'light'
      ? simulateLight(payload, type, budgets[type], ranker.minScoreThreshold)
      : simulateDeep(payload, edited, type)

  // Chapters first, as rankAll ranks them.
  const chapters = simulateType('chapters')
  const types: Record<RetrievalType, TypeSimulation | TypeRefusal> = {
    chapters,
    entities: simulateType('entities'),
    lore: simulateType('lore'),
    happenings: simulateType('happenings'),
    threads: simulateType('threads'),
  }
  return {
    mode: payload.capture_mode,
    types: markUnfaithful(types, unfaithfulReasons(payload, leaves, types)),
  }
}
