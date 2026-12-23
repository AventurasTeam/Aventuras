import type {
  CaptureCandidate,
  CaptureKeywordInjection,
  DropReason,
  ProbeCapturePayload,
} from '@/lib/db'
import {
  walkBudget,
  type QueryWeights,
  type RankerParams,
  type RetrievalType,
  type WalkRow,
} from '@/lib/retrieval'

import { replayType } from './replay'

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

type ProvenRow = { row: CaptureCandidate; walkRow: WalkRow }

const INJECTED_KIND: Partial<Record<RetrievalType, CaptureKeywordInjection['target_kind']>> = {
  entities: 'entity',
  lore: 'lore',
}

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

const seatsOf = (payload: ProbeCapturePayload, type: RetrievalType): CaptureKeywordInjection[] => {
  const kind = INJECTED_KIND[type]
  return kind === undefined
    ? []
    : payload.keyword_injections.filter((i) => i.seated && i.target_kind === kind)
}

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
function rankOrder(type: RetrievalType, rows: readonly CaptureCandidate[]): ProvenRow[] {
  const ranked = rows.filter((r) => r.mmr_rank !== null)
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
    if (typeof row.tokens_estimated !== 'number') {
      throw new Error(`${at} is ranked but carries no tokens_estimated`)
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
  const order = rankOrder(type, payload.pools[type])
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

function simulateDeep(
  payload: ProbeCapturePayload,
  edited: ProbeCapturePayload,
  type: RetrievalType,
): TypeSimulation {
  const replayed = replayType(edited, type)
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

/**
 * Re-ranks a decoded capture under `edit` (probe.md → Simulator contract). Pure: the payload is
 * read, never written, and the edit merges into a fresh copy of its params.
 */
export function simulateCapture(
  payload: ProbeCapturePayload,
  edit: SimulationEdit,
): SimulationResult {
  const ranker = mergeParams(payload.params.ranker, edit.ranker)
  const budgets = mergeLeaves<RetrievalType>(payload.params.retrievalBudgets, edit.budgets)
  const edited: ProbeCapturePayload = {
    ...payload,
    params: { ...payload.params, ranker, retrievalBudgets: budgets },
  }
  const simulateType = (type: RetrievalType): TypeSimulation =>
    payload.capture_mode === 'light'
      ? simulateLight(payload, type, budgets[type], ranker.minScoreThreshold)
      : simulateDeep(payload, edited, type)

  // Chapters first, as rankAll ranks them.
  const chapters = simulateType('chapters')
  return {
    mode: payload.capture_mode,
    types: {
      chapters,
      entities: simulateType('entities'),
      lore: simulateType('lore'),
      happenings: simulateType('happenings'),
      threads: simulateType('threads'),
    },
  }
}
