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
  type RankerParams,
  type RetrievalType,
  type WalkRow,
} from '@/lib/retrieval'

import { replayType } from './replay'
import { assertRankerParams, RankerParamsError } from './validate'

/** Overrides merged per leaf over the captured params; an undefined leaf keeps the captured value. */
export type SimulationEdit = {
  readonly budgets?: Readonly<Partial<Record<RetrievalType, number>>>
  readonly ranker?: {
    readonly weights?: Readonly<Partial<QueryWeights>>
    readonly lambda?: Readonly<Partial<Record<RetrievalType, number>>>
    readonly pinBoost?: Readonly<Partial<Record<RetrievalType, number>>>
    readonly lambdaDiv?: number
    readonly kwBoost?: number
    readonly tauRevive?: number
    readonly minScoreThreshold?: number
    readonly chapterBoost?: number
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
  /** The open capture's own row, not a copy. */
  captured: Readonly<CaptureCandidate>
  simulated: SimulatedValues
  /** 'seated' = dropped before, seated now; 'dropped' = the reverse; null = unchanged. */
  selectionFlip: 'seated' | 'dropped' | null
  /** Any of SCORE_FIELDS differs. */
  scoreMoved: boolean
  dropReasonChanged: boolean
  bypassChanged: boolean
}

export type SimulatedSeat = { target_id: string; display_name: string } & (
  | { via: 'keyword'; target_kind: CaptureKeywordInjection['target_kind'] }
  | { via: 'ranked'; target_kind: CaptureCandidate['target_kind'] }
)

/** The one reason that can mark each type (probe.md → Edits a capture can't answer exactly). */
type UnfaithfulReasonOf = {
  entities: 'keyword-seats'
  lore: 'keyword-seats'
  happenings: 'chapter-boost'
  threads: never
  chapters: never
}
export type UnfaithfulReason<T extends RetrievalType = RetrievalType> = UnfaithfulReasonOf[T]

/** What either path computes. It carries no `faithful`, so a result can't skip markTypes. */
type ComputedType = {
  status: 'simulated'
  selection: readonly SimulatedSeat[]
  funnel: ProbeCapturePayload['funnels'][RetrievalType]
  rows: readonly SimulatedRow[]
}

// Distributes over the reasons, so a type that none can mark is only ever faithful.
type Faithfulness<R> =
  | { faithful: true }
  | (R extends unknown ? { faithful: false; reason: R } : never)

export type TypeSimulation<T extends RetrievalType = RetrievalType> = ComputedType &
  Faithfulness<UnfaithfulReason<T>>

export type TypeRefusal = { status: 'refused'; reason: 'pre-filtered-row' }

type SimulatedTypes<R extends TypeRefusal> = { [T in RetrievalType]: TypeSimulation<T> | R }

/** Only a deep edit can refuse a type: a light one never re-ranks, so it promotes no row. */
export type SimulationResult =
  | { mode: 'light'; types: SimulatedTypes<never> }
  | { mode: 'deep'; types: SimulatedTypes<TypeRefusal> }

type RankerEdit = NonNullable<SimulationEdit['ranker']>
type ScalarLeaf = Exclude<keyof RankerEdit, 'weights' | 'lambda' | 'pinBoost'>

type BudgetPath = `retrievalBudgets.${RetrievalType}`
type RankerLeafPath =
  | `ranker.weights.${keyof QueryWeights}`
  | `ranker.${'lambda' | 'pinBoost'}.${RetrievalType}`
  | `ranker.${ScalarLeaf}`

/** A leaf an edit can set, as its dotted path under `params`. */
export type EditedLeaf = BudgetPath | RankerLeafPath
type DeepOnlyLeaf = Exclude<RankerLeafPath, 'ranker.minScoreThreshold'>

export type SimulationRefusal =
  | { readonly reason: 'failed-capture' }
  /** Any ranker param, not just an edited leaf: the captured ones are range-checked too. */
  | { readonly reason: 'out-of-range'; readonly field: BudgetPath | `ranker.${string}` }
  | { readonly reason: 'light-capture-edit'; readonly field: DeepOnlyLeaf }

export class SimulationRefusedError extends Error {
  readonly refusal: SimulationRefusal

  constructor(refusal: SimulationRefusal, message: string) {
    super(message)
    this.name = 'SimulationRefusedError'
    this.refusal = refusal
  }
}

// Records, not lists: a leaf added to QueryWeights or to the ranker edit fails to compile here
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
function editedLeaves(payload: ProbeCapturePayload, edit: SimulationEdit): Set<EditedLeaf> {
  const edited = new Set<EditedLeaf>()
  // Absent or equal to the captured value is no edit, so restating a value refuses and marks nothing.
  const compare = (path: EditedLeaf, value: number | undefined, captured: number): void => {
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

/** Every ranker leaf but the threshold moves MMR's pick order, which needs deep's vectors. */
export const needsVectors = (leaf: EditedLeaf): leaf is DeepOnlyLeaf =>
  leaf.startsWith('ranker.') && leaf !== 'ranker.minScoreThreshold'

function refuseUnsimulatable(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<EditedLeaf>,
  ranker: RankerParams,
  budgets: Readonly<Record<RetrievalType, number>>,
): void {
  try {
    assertRankerParams(ranker)
  } catch (error) {
    if (!(error instanceof RankerParamsError)) throw error
    const field = `ranker.${error.field}` as const
    throw new SimulationRefusedError({ reason: 'out-of-range', field }, error.message)
  }
  for (const type of RETRIEVAL_TYPES) {
    const budget = budgets[type]
    if (!(Number.isFinite(budget) && budget >= 0)) {
      throw new SimulationRefusedError(
        { reason: 'out-of-range', field: `retrievalBudgets.${type}` },
        `budget ${type} must be a finite non-negative number, got ${budget}`,
      )
    }
  }
  if (payload.capture_mode !== 'light') return
  const field = [...leaves].find(needsVectors)
  if (field !== undefined) {
    throw new SimulationRefusedError(
      { reason: 'light-capture-edit', field },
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

/** The ranker values an edit runs under: each leaf the capture holds, as edited or as captured. */
export function mergeRankerParams(
  captured: RankerParams,
  edit: SimulationEdit['ranker'] = {},
): RankerParams {
  // Built apart from the spread, which would hide a leaf missing here as its captured value.
  const scalars: Record<ScalarLeaf, number> = {
    lambdaDiv: edit.lambdaDiv ?? captured.lambdaDiv,
    kwBoost: edit.kwBoost ?? captured.kwBoost,
    tauRevive: edit.tauRevive ?? captured.tauRevive,
    minScoreThreshold: edit.minScoreThreshold ?? captured.minScoreThreshold,
    chapterBoost: edit.chapterBoost ?? captured.chapterBoost,
  }
  return {
    ...captured,
    ...scalars,
    weights: mergeLeaves<keyof QueryWeights>(captured.weights, edit.weights),
    lambda: mergeLeaves<RetrievalType>(captured.lambda, edit.lambda),
    pinBoost: mergeLeaves<RetrievalType>(captured.pinBoost, edit.pinBoost),
  }
}

const seatsOf = (payload: ProbeCapturePayload, type: RetrievalType): CaptureKeywordInjection[] =>
  payload.keyword_injections.filter((i) => i.seated && TYPE_OF_KIND[i.target_kind] === type)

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
): ComputedType {
  const ranked = rows
    .flatMap((r) =>
      r.simulated.selected && r.simulated.mmr_rank !== null
        ? [{ rank: r.simulated.mmr_rank, row: r.captured }]
        : [],
    )
    .sort((a, b) => a.rank - b.rank)
  const selection: SimulatedSeat[] = [
    ...seatsOf(payload, type).map(
      (seat): SimulatedSeat => ({
        via: 'keyword',
        target_kind: seat.target_kind,
        target_id: seat.target_id,
        display_name: seat.display_name,
      }),
    ),
    ...ranked.map(
      ({ row }): SimulatedSeat => ({
        via: 'ranked',
        target_kind: row.target_kind,
        target_id: row.target_id,
        display_name: row.display_name,
      }),
    ),
  ]
  const { pool_size, pre_filtered_size } = payload.funnels[type]
  return {
    status: 'simulated',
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

function provenCost(row: CaptureCandidate, at: string, where: 'ranked' | 'pre-filtered'): number {
  const cost = row.tokens_estimated
  if (typeof cost !== 'number') {
    throw new Error(`${at} is ${where} but carries no tokens_estimated`)
  }
  if (!Number.isFinite(cost) || cost < 0) {
    throw new Error(`${at} carries tokens_estimated ${cost}, not a finite non-negative cost`)
  }
  return cost
}

// Proved, not trusted: a corrupt capture fails here instead of walking to a plausible selection.
function rankOrder(payload: ProbeCapturePayload, type: RetrievalType): ProvenRow[] {
  const pool = payload.pools[type]
  const deep = payload.capture_mode === 'deep'
  const ranked: CaptureCandidate[] = []
  for (const row of pool) {
    const at = `capture ${type} row ${row.target_id}`
    // Every row's flag, not just a ranked one's: the flips and the chapter-set check rest on it.
    if (typeof row.selected !== 'boolean') throw new Error(`${at} carries no selected flag`)
    if (row.mmr_rank !== null) {
      ranked.push(row)
    } else if (!deep && row.tokens_estimated != null) {
      // A light capture writes none, and no light walk would show this one.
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
  // Results are keyed by id. A cut keyword row may sit in the pool too; a seated one left it.
  const ids = new Set<string>()
  for (const { target_id } of [...seatsOf(payload, type), ...pool]) {
    if (ids.has(target_id)) throw new Error(`capture ${type} holds ${target_id} twice`)
    ids.add(target_id)
  }
  // A deep edit can lift a cut row into the walk, which spends its cost.
  if (deep) {
    for (const row of pool) {
      if (row.mmr_rank === null) {
        provenCost(row, `capture ${type} row ${row.target_id}`, 'pre-filtered')
      }
    }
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
    byRank[rank] = {
      row,
      walkRow: {
        mmrScore: row.mmr_score,
        bypassTriggered: row.bypass_triggered,
        tokensEstimated: provenCost(row, at, 'ranked'),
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
): ComputedType {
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

// A query has a vector for the whole pass or none of it, and the blend skips a null: a row that
// lost one would re-rank to a plausible place.
function proveSims(payload: ProbeCapturePayload, type: RetrievalType): void {
  const rows = RETRIEVAL_TYPES.flatMap((t) => payload.pools[t])
  payload.queries.forEach((_, query) => {
    if (rows.every((row) => row.sims[query] === null)) return
    const lacking = payload.pools[type].find((row) => row.sims[query] === null)
    if (lacking === undefined) return
    throw new Error(
      `capture ${type} row ${lacking.target_id} lacks a similarity the capture has for query ${query}`,
    )
  })
}

function simulateDeep(
  payload: ProbeCapturePayload,
  edited: ProbeCapturePayload,
  type: RetrievalType,
): ComputedType | TypeRefusal {
  // Proved first, as a light walk is, or a damaged capture re-ranks to a plausible selection.
  rankOrder(payload, type)
  proveSims(payload, type)
  const replayed = replayType(edited, type)
  const traceById = new Map(replayed.traces.map((t) => [t.id, t]))
  const rows: SimulatedRow[] = []
  for (const captured of payload.pools[type]) {
    const t = traceById.get(captured.target_id)
    if (t === undefined) {
      throw new Error(`replay traced no row for capture ${type} row ${captured.target_id}`)
    }
    // The walk tests the minimum and the bypass before it reads a cost.
    const lifted = captured.mmr_rank === null && t.mmrRank !== null
    if (lifted && t.dropReason !== 'below_threshold') {
      return { status: 'refused', reason: 'pre-filtered-row' }
    }
    rows.push(
      rowOf(captured, {
        sim_blend: t.simBlend,
        recency_factor: t.recencyFactor,
        kw_boost_value: t.kwBoostValue,
        bypass_triggered: t.bypassTriggered,
        final_score: t.finalScore,
        mmr_score: t.mmrScore,
        mmr_rank: t.mmrRank,
        selected: t.selected,
        drop_reason: t.dropReason,
      }),
    )
  }
  return simulation(
    payload,
    type,
    rows,
    edited.params.retrievalBudgets[type],
    replayed.funnel.tokensUsed,
  )
}

const SEAT_TYPES = ['entities', 'lore'] as const

/**
 * Seat caps are budget shares and seated rows are unscored, so a budget edit can't say who'd sit
 * (probe.md → Edits a capture can't answer exactly). Crossing types needs cascade at depth 2+.
 */
function keywordSeatTypes(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<EditedLeaf>,
): ReadonlySet<(typeof SEAT_TYPES)[number]> {
  const { cascade, cascadeMaxDepth } = payload.params.keywordRetrieval
  const crossesTypes = cascade && cascadeMaxDepth >= 2
  const edited = SEAT_TYPES.filter(
    (type) =>
      leaves.has(`retrievalBudgets.${type}`) &&
      payload.keyword_injections.some((row) => TYPE_OF_KIND[row.target_kind] === type),
  )
  return new Set(crossesTypes && edited.length > 0 ? SEAT_TYPES : edited)
}

// Happenings keep the boost the captured chapter set gave them, on both paths, so a moved set
// leaves them scored against a set the edit doesn't seat.
function chapterSetMoved(chapters: ComputedType | TypeRefusal): boolean {
  // A refused chapters result has no simulated set, so it can't be shown unmoved.
  if (chapters.status === 'refused') return true
  // No keyword seats a chapter, so the rows alone hold the set.
  return chapters.rows.some((row) => row.selectionFlip !== null)
}

const faithful = <R extends TypeRefusal>(computed: ComputedType | R) =>
  computed.status === 'refused' ? computed : { ...computed, faithful: true as const }

// A marked type keeps the result the engine computed; a refused one has none to mark.
const markWhen = <R extends TypeRefusal, U extends UnfaithfulReason>(
  marked: boolean,
  reason: U,
  computed: ComputedType | R,
) =>
  marked && computed.status === 'simulated'
    ? { ...computed, faithful: false as const, reason }
    : faithful(computed)

function markTypes<R extends TypeRefusal>(
  payload: ProbeCapturePayload,
  leaves: ReadonlySet<EditedLeaf>,
  computed: Record<RetrievalType, ComputedType | R>,
): SimulatedTypes<R> {
  const seats = keywordSeatTypes(payload, leaves)
  const moved = chapterSetMoved(computed.chapters)
  return {
    entities: markWhen(seats.has('entities'), 'keyword-seats', computed.entities),
    lore: markWhen(seats.has('lore'), 'keyword-seats', computed.lore),
    happenings: markWhen(moved, 'chapter-boost', computed.happenings),
    threads: faithful(computed.threads),
    chapters: faithful(computed.chapters),
  }
}

const simulateTypes = <T>(simulate: (type: RetrievalType) => T): Record<RetrievalType, T> => ({
  // First, as rankAll ranks them.
  chapters: simulate('chapters'),
  entities: simulate('entities'),
  lore: simulate('lore'),
  happenings: simulate('happenings'),
  threads: simulate('threads'),
})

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
      { reason: 'failed-capture' },
      `a failed capture (${payload.failure_reason}) cannot be simulated`,
    )
  }
  const ranker = mergeRankerParams(payload.params.ranker, edit.ranker)
  const budgets = mergeLeaves<RetrievalType>(payload.params.retrievalBudgets, edit.budgets)
  const leaves = editedLeaves(payload, edit)
  refuseUnsimulatable(payload, leaves, ranker, budgets)
  const edited: ProbeCapturePayload = {
    ...payload,
    params: { ...payload.params, ranker, retrievalBudgets: budgets },
  }
  if (payload.capture_mode === 'light') {
    const computed = simulateTypes((type) =>
      simulateLight(payload, type, budgets[type], ranker.minScoreThreshold),
    )
    return { mode: 'light', types: markTypes<never>(payload, leaves, computed) }
  }
  const computed = simulateTypes((type) => simulateDeep(payload, edited, type))
  return { mode: 'deep', types: markTypes<TypeRefusal>(payload, leaves, computed) }
}
