import type { Delta } from '@/lib/db'
import {
  LOG_SUBSYSTEMS,
  subsystemOf,
  type HttpCall,
  type LogEntry,
  type LogLevel,
  type LogSubsystem,
  type TurnCapture,
} from '@/lib/diagnostics'
import type { DiffTable } from '@/lib/history'
import type { EditedLeaf, SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'

export const STATUS_BUCKETS = ['1xx', '2xx', '3xx', '4xx', '5xx'] as const

export type StatusBucket = (typeof STATUS_BUCKETS)[number]

/** The status's hundreds bucket for 100-599; null for undefined or anything outside. */
export function statusBucket(status: number | undefined): StatusBucket | null {
  if (status === undefined || !(status >= 100 && status < 600)) return null
  return STATUS_BUCKETS[Math.floor(status / 100) - 1]
}

export type CallState = HttpCall['state']

// A record, so a member left out fails to compile: rows holding it would hide under every filter.
// Its key order is the chips' order.
export const CALL_STATES = Object.keys({
  in_flight: true,
  completed: true,
  failed: true,
} satisfies Record<CallState, true>) as readonly CallState[]

export const LOG_LEVELS = Object.keys({
  warn: true,
  error: true,
  debug: true,
} satisfies Record<LogLevel, true>) as readonly LogLevel[]

export type RunOutcome = NonNullable<TurnCapture['outcome']>

export const RUN_OUTCOMES = Object.keys({
  completed: true,
  aborted: true,
  failed: true,
} satisfies Record<RunOutcome, true>) as readonly RunOutcome[]

/** A turn by its key (it can be `run:<actionId>`), or one run. */
export type TurnsSelection = { kind: 'turn'; key: string } | { kind: 'run'; actionId: string }

export type TurnsSlot = {
  outcomes: readonly RunOutcome[]
  expandedTurns: readonly string[]
  selection: TurnsSelection | null
  /** The phone's pushed detail; only the phone form sets it. */
  detailPushed: boolean
  /** A selection was evicted. A press, another branch or story, or leaving the tab clears it. */
  agedOutNote: boolean
  /** The inline open row of each section; a Sheet is the body's own state. */
  openCallId: string | null
  openLogId: string | null
  /** One-shot: the tree item (`turn:<key>` or `run:<actionId>`) an arrival scrolls to. */
  focusKey: string | null
}

export type CallLogSlot = {
  search: string
  states: readonly CallState[]
  /** Hidden rather than shown, so a source first seen later shows. */
  hiddenSources: readonly string[]
  /** A call with no status passes whatever is selected. */
  buckets: readonly StatusBucket[]
  /** The Turn tag. */
  actionId: string | null
  /** Unread on phone, where an arrival still sets it until its focus is done or dropped. */
  expandedId: string | null
  /** One-shot, from an arrival. */
  focusId: string | null
}

export type LogsSlot = {
  kind: string
  levels: readonly LogLevel[]
  subsystems: readonly LogSubsystem[]
  actionId: string | null
  expandedId: string | null
  focusId: string | null
}

export const DELTA_TIME_RANGES = ['all', '5m', '15m', '1h', '6h', '24h'] as const

export type DeltaTimeRange = (typeof DELTA_TIME_RANGES)[number]

const MINUTE_MS = 60_000

const DELTA_TIME_SPANS_MS: Readonly<Record<Exclude<DeltaTimeRange, 'all'>, number>> = {
  '5m': 5 * MINUTE_MS,
  '15m': 15 * MINUTE_MS,
  '1h': 60 * MINUTE_MS,
  '6h': 360 * MINUTE_MS,
  '24h': 1440 * MINUTE_MS,
}

/** The range's lower bound, null for `all`. */
export function deltaTimeFloor(range: DeltaTimeRange, nowMs: number): number | null {
  return range === 'all' ? null : nowMs - DELTA_TIME_SPANS_MS[range]
}

/** An arrival's row, until the list has scrolled to it. */
export type DeltaLogFocus = {
  readonly row: Delta
  /** The typed text that hides the row; null when none does. */
  readonly hiddenBy: string | null
}

export type DeltaLogSlot = {
  scope: 'branch' | 'all'
  search: string
  /** Null for every one. */
  sources: readonly Delta['source'][] | null
  tables: readonly DiffTable[] | null
  timeRange: DeltaTimeRange
  /** The Turn tag. */
  actionId: string | null
  focus: DeltaLogFocus | null
}

export const PROBE_FILTERS = ['all', 'failed', 'deep'] as const

export type ProbeFilter = (typeof PROBE_FILTERS)[number]

export const PROBE_SORTS = ['newest', 'tokens', 'skipped', 'size'] as const

export type ProbeSort = (typeof PROBE_SORTS)[number]

export type ProbeSectionId = 'selected' | 'queries' | RetrievalType

export type ProbeRowFilter = 'all' | 'seated' | 'dropped' | 'revived' | 'changes'

export type ProbeView = {
  section: ProbeSectionId
  rowFilter: ProbeRowFilter
  /**
   * Open groups, by key: `Selected`'s, a type's keyword matches, the keyword scan block, and
   * `settings`, the header's settings line.
   */
  expanded: readonly string[]
}

/** A value the panel offers: the simulator also takes the decays and pin boosts that ship at 0. */
export type PanelLeaf = Extract<
  EditedLeaf,
  | `retrievalBudgets.${RetrievalType}`
  | 'ranker.minScoreThreshold'
  | `ranker.weights.${'action' | 'digest' | 'summary' | 'direct'}`
  | `ranker.lambda.${'entities' | 'happenings' | 'threads'}`
  | 'ranker.kwBoost'
  | 'ranker.chapterBoost'
  | 'ranker.pinBoost.lore'
  | 'ranker.tauRevive'
  | 'ranker.lambdaDiv'
>

export type ProbeSimulation = {
  /**
   * What the inputs hold; a leaf absent here shows its captured value. `null` is an empty field,
   * `NaN` text that isn't a number.
   */
  draft: Readonly<Partial<Record<PanelLeaf, number | null>>>
  /**
   * The last edit with no bad value (`draftProblems`). The tables show it or, while a value is bad,
   * the last result shown: this one may be a half-typed value that never showed.
   */
  applied: SimulationEdit
}

export type ProbeOpenCapture = {
  kind: 'capture'
  branchId: string
  captureId: string
  entryNumber: number
  /** Null in inspect. */
  simulate: ProbeSimulation | null
}

/** `No capture for this turn`. */
export type ProbeOpenMissing = {
  kind: 'missing'
  branchId: string
  entryId: string
  /** The pressed entry's own number. */
  entryNumber: number
  /** The pressed entry is a user action that is the branch's last row. */
  unanswered: boolean
}

export type ProbeOpen = ProbeOpenCapture | ProbeOpenMissing

export type ProbeSlot = {
  filter: ProbeFilter
  sort: ProbeSort
  /** Null shows the list. The number is the top bar's `entry #<n>`. */
  open: ProbeOpen | null
  view: ProbeView
}

export const TURNS_SLOT_DEFAULTS: TurnsSlot = {
  outcomes: RUN_OUTCOMES,
  expandedTurns: [],
  selection: null,
  detailPushed: false,
  agedOutNote: false,
  openCallId: null,
  openLogId: null,
  focusKey: null,
}

export const CALL_LOG_SLOT_DEFAULTS: CallLogSlot = {
  search: '',
  states: CALL_STATES,
  hiddenSources: [],
  buckets: STATUS_BUCKETS,
  actionId: null,
  expandedId: null,
  focusId: null,
}

export const LOGS_SLOT_DEFAULTS: LogsSlot = {
  kind: '',
  levels: LOG_LEVELS,
  subsystems: LOG_SUBSYSTEMS,
  actionId: null,
  expandedId: null,
  focusId: null,
}

export const DELTA_LOG_SLOT_DEFAULTS: DeltaLogSlot = {
  scope: 'branch',
  search: '',
  sources: null,
  tables: null,
  timeRange: 'all',
  actionId: null,
  focus: null,
}

export const PROBE_VIEW_DEFAULTS: ProbeView = {
  section: 'selected',
  rowFilter: 'all',
  expanded: [],
}

export const PROBE_SLOT_DEFAULTS: ProbeSlot = {
  filter: 'all',
  sort: 'newest',
  open: null,
  view: PROBE_VIEW_DEFAULTS,
}

export const EMPTY_SIMULATION: ProbeSimulation = { draft: {}, applied: {} }

function withValue<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values : [...values, value]
}

function withoutValue<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values.filter((held) => held !== value) : values
}

/** The slot without the arrival still to land in it, nor the row that arrival opened. */
export function withoutPendingFocus<
  S extends { expandedId: string | null; focusId: string | null },
>(slot: S): S {
  if (slot.focusId === null) return slot
  const expandedId = slot.expandedId === slot.focusId ? null : slot.expandedId
  return { ...slot, focusId: null, expandedId }
}

/** The call's own values added to the selections lacking them; the text and the tag stay. */
export function withCallShown(slot: CallLogSlot, call: HttpCall): CallLogSlot {
  const bucket = statusBucket(call.status)
  return {
    ...slot,
    states: withValue(slot.states, call.state),
    hiddenSources:
      call.source === undefined
        ? slot.hiddenSources
        : withoutValue(slot.hiddenSources, call.source),
    buckets: bucket === null ? slot.buckets : withValue(slot.buckets, bucket),
  }
}

/** The entry's own values added to the selections lacking them; the text and the tag stay. */
export function withEntryShown(slot: LogsSlot, entry: LogEntry): LogsSlot {
  return {
    ...slot,
    levels: withValue(slot.levels, entry.level),
    subsystems: withValue(slot.subsystems, subsystemOf(entry.kind)),
  }
}

/** Replaces the Turn tag, adds the focus row's values to selections lacking them; text stays. */
export function nudgeCallLog(
  slot: CallLogSlot,
  actionId: string,
  focus: HttpCall | undefined,
): CallLogSlot {
  if (focus === undefined) return { ...withoutPendingFocus(slot), actionId }
  return { ...withCallShown(slot, focus), actionId, expandedId: focus.id, focusId: focus.id }
}

/** Replaces the Turn tag, adds the focus row's values to selections lacking them; text stays. */
export function nudgeLogs(slot: LogsSlot, actionId: string, focus: LogEntry | undefined): LogsSlot {
  if (focus === undefined) return { ...withoutPendingFocus(slot), actionId }
  return { ...withEntryShown(slot, focus), actionId, expandedId: focus.id, focusId: focus.id }
}

/** Opens the capture in inspect, on its default view; the filter and the sort stay. */
export function withCaptureOpen(
  slot: ProbeSlot,
  capture: { branchId: string; captureId: string; entryNumber: number },
): ProbeSlot {
  const { branchId, captureId, entryNumber } = capture
  return {
    ...slot,
    open: { kind: 'capture', branchId, captureId, entryNumber, simulate: null },
    view: PROBE_VIEW_DEFAULTS,
  }
}

/** Opens `No capture for this turn`; the filter, the sort and the view stay. */
export function withNoCapture(slot: ProbeSlot, pressed: Omit<ProbeOpenMissing, 'kind'>): ProbeSlot {
  const { branchId, entryId, entryNumber, unanswered } = pressed
  return { ...slot, open: { kind: 'missing', branchId, entryId, entryNumber, unanswered } }
}

/** Closes the capture by its id: a late answer about one never closes another opened since. */
export function withCaptureClosed(slot: ProbeSlot, captureId: string): ProbeSlot {
  const { open } = slot
  if (open?.kind !== 'capture' || open.captureId !== captureId) return slot
  return { ...slot, open: null }
}

export function withListShown(slot: ProbeSlot): ProbeSlot {
  return slot.open === null ? slot : { ...slot, open: null }
}

/** Shows the list with the filter back at `all`. */
export function withAllCapturesShown(slot: ProbeSlot): ProbeSlot {
  const listed = withListShown(slot)
  return listed.filter === 'all' ? listed : { ...listed, filter: 'all' }
}

/** Puts that open capture in simulate with no edits, on `Changes only`; the section stays. */
export function withSimulateEntered(slot: ProbeSlot, captureId: string): ProbeSlot {
  const { open, view } = slot
  if (open?.kind !== 'capture' || open.captureId !== captureId || open.simulate !== null) {
    return slot
  }
  return {
    ...slot,
    open: { ...open, simulate: EMPTY_SIMULATION },
    view: { ...view, rowFilter: 'changes' },
  }
}

/** Back to inspect, the edits gone. */
export function withSimulateLeft(slot: ProbeSlot): ProbeSlot {
  const { open, view } = slot
  if (open?.kind !== 'capture' || open.simulate === null) return slot
  return {
    ...slot,
    open: { ...open, simulate: null },
    // Inspect has no `Changes only`.
    view: view.rowFilter === 'changes' ? { ...view, rowFilter: 'all' } : view,
  }
}

/** Updates that capture's standing step. A press that lands after it has gone writes nothing. */
export function withSimulation(
  slot: ProbeSlot,
  captureId: string,
  update: (step: ProbeSimulation) => ProbeSimulation,
): ProbeSlot {
  const { open } = slot
  if (open?.kind !== 'capture' || open.captureId !== captureId || open.simulate === null) {
    return slot
  }
  const simulate = update(open.simulate)
  return simulate === open.simulate ? slot : { ...slot, open: { ...open, simulate } }
}
