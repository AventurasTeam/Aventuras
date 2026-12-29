import { deltas, type Delta } from '@/lib/db'
import { DIFF_TABLES, isDiffTable } from '@/lib/history'
import {
  DELTA_LOG_SLOT_DEFAULTS,
  deltaTimeFloor,
  type DeltaLogFocus,
  type DeltaLogSlot,
} from '@/lib/stores'

// The list reads its window later than a nudge does: a row about to leave it counts as outside.
const WINDOW_SLACK_MS = 10_000

// The store notifies its readers of any new slot, so a patch that changes nothing returns the old.
function patched(slot: DeltaLogSlot, patch: Partial<DeltaLogSlot>): DeltaLogSlot {
  const keys = Object.keys(patch) as (keyof DeltaLogSlot)[]
  return keys.some((key) => patch[key] !== slot[key]) ? { ...slot, ...patch } : slot
}

/** Null for every one of `all`, as the slot holds it. */
function including<T>(
  selection: readonly T[] | null,
  value: T,
  all: readonly T[],
): readonly T[] | null {
  if (selection === null || selection.includes(value)) return selection
  const next = [...selection, value]
  return next.length === all.length ? null : next
}

/** Each filter that would hide `row` widened to show it; the text and the Turn tag stay. */
export function withDeltaShown(
  slot: DeltaLogSlot,
  row: Delta,
  selectedBranchId: string,
  nowMs: number,
): DeltaLogSlot {
  const floor = deltaTimeFloor(slot.timeRange, nowMs + WINDOW_SLACK_MS)
  return patched(slot, {
    scope: row.branchId === selectedBranchId ? slot.scope : 'all',
    sources: including(slot.sources, row.source, deltas.source.enumValues),
    // No selection can name a table outside the twelve; null lists it.
    tables: isDiffTable(row.targetTable)
      ? including(slot.tables, row.targetTable, DIFF_TABLES)
      : null,
    timeRange: floor !== null && row.createdAt < floor ? 'all' : slot.timeRange,
  })
}

/** An arrival into the slot: its Turn tag and its focus, whose row the filters then show. */
export function nudgeDeltaLog(
  slot: DeltaLogSlot,
  actionId: string,
  found: { focus: DeltaLogFocus; selectedBranchId: string } | null,
  nowMs: number,
): DeltaLogSlot {
  const shown =
    found === null ? slot : withDeltaShown(slot, found.focus.row, found.selectedBranchId, nowMs)
  return patched(shown, { actionId, focus: found?.focus ?? null })
}

/** The scope and the Turn tag stay. */
export function clearDeltaLogFilters(slot: DeltaLogSlot): DeltaLogSlot {
  const { search, sources, tables, timeRange } = DELTA_LOG_SLOT_DEFAULTS
  return patched(slot, { search, sources, tables, timeRange, focus: null })
}

/** What `clearDeltaLogFilters` resets, the focus aside. */
export function deltaLogFiltersAtDefault(slot: DeltaLogSlot): boolean {
  const { search, sources, tables, timeRange } = DELTA_LOG_SLOT_DEFAULTS
  return (
    slot.search.trim() === search &&
    slot.sources === sources &&
    slot.tables === tables &&
    slot.timeRange === timeRange
  )
}
