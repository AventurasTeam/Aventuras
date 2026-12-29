import type { ProbeCapturePayload } from '@/lib/db'
import type { EditedLeaf, SimulationEdit } from '@/lib/probe'
import { QUERY_SLOT_OF_SOURCE, RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'
import type { ProbeSimulation } from '@/lib/stores'

type Params = ProbeCapturePayload['params']
type Draft = ProbeSimulation['draft']

export type BudgetLeaf = `retrievalBudgets.${RetrievalType}`

export type PanelLeaf = Extract<
  EditedLeaf,
  | BudgetLeaf
  | 'ranker.minScoreThreshold'
  | `ranker.weights.${'action' | 'digest' | 'summary' | 'direct'}`
  | `ranker.lambda.${'entities' | 'happenings' | 'threads'}`
  | 'ranker.kwBoost'
  | 'ranker.chapterBoost'
  | 'ranker.pinBoost.lore'
  | 'ranker.tauRevive'
  | 'ranker.lambdaDiv'
>

const BUDGET_PATH = 'retrievalBudgets.'

export const isBudgetLeaf = (leaf: string): leaf is BudgetLeaf => leaf.startsWith(BUDGET_PATH)

export const typeOfBudget = (leaf: BudgetLeaf): RetrievalType =>
  leaf.slice(BUDGET_PATH.length) as RetrievalType

export type LeafGroup = 'budgets' | 'threshold' | 'weights' | 'decay' | 'boosts' | 'revival'

export type LeafSpec = {
  leaf: PanelLeaf
  group: LeafGroup
  /** Offered on a deep capture alone. */
  deepOnly: boolean
  /** A whole number. */
  integer: boolean
  min: number
  max: number
}

type LeafRule = Omit<LeafSpec, 'leaf'>

// Any whole number a story can hold: past a safe integer the tokens used lose count.
const BUDGET: LeafRule = {
  group: 'budgets',
  deepOnly: false,
  integer: true,
  min: 0,
  max: Number.MAX_SAFE_INTEGER,
}
// The engine takes any finite weight, decay or boost. Near the float limit one scores its rows NaN
// or 0, and the type reads as a faithful empty selection; these ceilings stay far below that.
const WEIGHT: LeafRule = { group: 'weights', deepOnly: true, integer: false, min: 0, max: 100 }
const DECAY: LeafRule = { group: 'decay', deepOnly: true, integer: false, min: 0, max: 10 }
const BOOST: LeafRule = { group: 'boosts', deepOnly: true, integer: false, min: 0, max: 10 }
const REVIVAL: LeafRule = { group: 'revival', deepOnly: true, integer: false, min: 0, max: 1 }

// A record, so a leaf left out, or one the simulator doesn't know, fails to compile. Its key order
// is the panel's.
const LEAF_RULES = {
  'retrievalBudgets.entities': BUDGET,
  'retrievalBudgets.lore': BUDGET,
  'retrievalBudgets.happenings': BUDGET,
  'retrievalBudgets.threads': BUDGET,
  'retrievalBudgets.chapters': BUDGET,
  'ranker.minScoreThreshold': {
    group: 'threshold',
    deepOnly: false,
    integer: false,
    min: 0,
    max: 1,
  },
  'ranker.weights.action': WEIGHT,
  'ranker.weights.digest': WEIGHT,
  'ranker.weights.summary': WEIGHT,
  'ranker.weights.direct': WEIGHT,
  'ranker.lambda.entities': DECAY,
  'ranker.lambda.happenings': DECAY,
  'ranker.lambda.threads': DECAY,
  'ranker.kwBoost': BOOST,
  // A multiplier: below 1 it would push a matched chapter's happenings down.
  'ranker.chapterBoost': { ...BOOST, min: 1 },
  'ranker.pinBoost.lore': BOOST,
  'ranker.tauRevive': REVIVAL,
  // At 0 every type would select nothing, so the engine's own floor is the smallest step above it.
  'ranker.lambdaDiv': { ...REVIVAL, min: Number.EPSILON },
} satisfies Record<PanelLeaf, LeafRule>

/** In panel order. */
export const PANEL_LEAVES: readonly LeafSpec[] = (Object.keys(LEAF_RULES) as PanelLeaf[]).map(
  (leaf) => ({ leaf, ...LEAF_RULES[leaf] }),
)

const LIGHT_LEAVES: readonly LeafSpec[] = PANEL_LEAVES.filter(({ deepOnly }) => !deepOnly)

/** Six on a light capture, eighteen on a deep one. */
export function leavesFor(mode: ProbeCapturePayload['capture_mode']): readonly LeafSpec[] {
  return mode === 'deep' ? PANEL_LEAVES : LIGHT_LEAVES
}

/** A leaf is its own dotted path under `params`; a group missing on the way throws. */
export function valueAt(params: Partial<Params>, leaf: string): unknown {
  return leaf.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], params)
}

/** Null for a captured budget that isn't a number. */
export function capturedValue(params: Params, leaf: PanelLeaf): number | null {
  const value = valueAt(params, leaf)
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** What the input shows: the draft's entry, else the captured value. */
export function shownValue(params: Params, draft: Draft, leaf: PanelLeaf): number | null {
  const entry = draft[leaf]
  // Never `??`: an emptied field is a null entry, and shows as empty.
  return entry === undefined ? capturedValue(params, leaf) : entry
}

export type LeafProblem = 'empty' | 'unreadable' | 'fraction' | 'range' | 'zero-weights'

function entryProblem({ integer, min, max }: LeafSpec, value: number | null): LeafProblem | null {
  if (value === null) return 'empty'
  if (Number.isNaN(value)) return 'unreadable'
  if (value < min || value > max) return 'range'
  return integer && !Number.isInteger(value) ? 'fraction' : null
}

// What the engine would refuse, not the panel's bounds: those would mark a value the story uses.
// Budgets alone: a capture whose ranker values are out of range never decodes.
function capturedProblem({ leaf, group }: LeafSpec, params: Params): LeafProblem | null {
  if (group !== 'budgets') return null
  const value = capturedValue(params, leaf)
  if (value === null) return 'empty'
  return value < 0 ? 'range' : null
}

// This turn's query weights if all are 0, else none. All-0 ties every blend, which past the
// pre-filter's cut lifts cut rows and reads as another refusal.
function zeroWeights(
  { capture_mode, params, queries }: ProbeCapturePayload,
  draft: Draft,
): PanelLeaf[] {
  // A light simulation re-weighs no query, and its panel offers no weight to mend.
  if (capture_mode !== 'deep') return []
  const asked = queries
    .filter(({ text }) => text !== '')
    .map(({ source }): PanelLeaf => `ranker.weights.${QUERY_SLOT_OF_SOURCE[source]}`)
  return asked.every((leaf) => shownValue(params, draft, leaf) === 0) ? asked : []
}

/** Every bad leaf at once. Empty when the draft can be applied. */
export function draftProblems(
  payload: ProbeCapturePayload,
  draft: Draft,
): Partial<Record<PanelLeaf, LeafProblem>> {
  const problems: Partial<Record<PanelLeaf, LeafProblem>> = {}
  for (const spec of PANEL_LEAVES) {
    const entry = draft[spec.leaf]
    const problem =
      entry === undefined ? capturedProblem(spec, payload.params) : entryProblem(spec, entry)
    if (problem !== null) problems[spec.leaf] = problem
  }
  for (const leaf of zeroWeights(payload, draft)) problems[leaf] = 'zero-weights'
  return problems
}

type Nested = { [key: string]: number | Nested }

function assignAt(at: Nested, [key, ...rest]: readonly string[], value: number): void {
  if (rest.length === 0) at[key] = value
  else assignAt((at[key] ??= {}) as Nested, rest, value)
}

/** The nested edit of a draft with no problem. It holds no empty group, so none means no edit. */
export function editOf(draft: Draft): SimulationEdit {
  const edit: Nested = {}
  for (const [leaf, value] of Object.entries(draft)) {
    // The edit nests as the captured params do, but for the budgets' name.
    const path = leaf.replace('retrievalBudgets', 'budgets').split('.')
    // -0 passes the bounds and would be drawn as "-0". The draft keeps it: a field handed 0
    // rewrites its text, and "-0.5" would end as 0.5.
    if (typeof value === 'number') assignAt(edit, path, Object.is(value, -0) ? 0 : value)
  }
  return edit as SimulationEdit
}

type LeafValue = readonly [leaf: PanelLeaf, value: number | null]

function withValues(
  step: ProbeSimulation,
  payload: ProbeCapturePayload,
  values: readonly LeafValue[],
): ProbeSimulation {
  const draft: Partial<Record<EditedLeaf, number | null>> = { ...step.draft }
  let moved = false
  for (const [leaf, value] of values) {
    // `Object.is` for both: a -0 over a captured 0 stays drafted, and NaN equals itself.
    const next = Object.is(value, capturedValue(payload.params, leaf)) ? undefined : value
    if (Object.is(draft[leaf], next)) continue
    moved = true
    if (next === undefined) delete draft[leaf]
    else draft[leaf] = next
  }
  if (!moved) return step
  const sound = Object.keys(draftProblems(payload, draft)).length === 0
  return { draft, applied: sound ? editOf(draft) : step.applied }
}

/** A leaf set to its captured value leaves the draft. */
export function withLeafSet(
  step: ProbeSimulation,
  payload: ProbeCapturePayload,
  leaf: PanelLeaf,
  value: number | null,
): ProbeSimulation {
  return withValues(step, payload, [[leaf, value]])
}

export function withLeafRestored(
  step: ProbeSimulation,
  payload: ProbeCapturePayload,
  leaf: PanelLeaf,
): ProbeSimulation {
  return withValues(step, payload, [[leaf, capturedValue(payload.params, leaf)]])
}

export function withBudgetsFilled(
  step: ProbeSimulation,
  payload: ProbeCapturePayload,
  budgets: Readonly<Record<RetrievalType, number>>,
): ProbeSimulation {
  return withValues(
    step,
    payload,
    RETRIEVAL_TYPES.map((type): LeafValue => [`retrievalBudgets.${type}`, budgets[type]]),
  )
}
