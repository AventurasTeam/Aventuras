import type { MultiSelectOption } from '@/components/ui/multi-select-state'
import type { SelectOption } from '@/components/ui/select'
import { deltas, type Delta } from '@/lib/db'
import { deltaTableLabel, DIFF_TABLES, type DeltaLogScope } from '@/lib/history'
import { t } from '@/lib/i18n'
import { DELTA_TIME_RANGES, type DeltaLogFocus, type DeltaLogSlot } from '@/lib/stores'

import { deltaLogFiltersAtDefault } from './delta-log-slot'
import { emptyStateOf, type TabEmptyState } from '../tab-model'

export const DELTA_SOURCES: readonly Delta['source'][] = deltas.source.enumValues

const DELTA_SCOPES: readonly DeltaLogSlot['scope'][] = ['branch', 'all']

/** Null when `values` holds every one of `all`. */
export function selectionOf<T extends string>(
  values: readonly string[],
  all: readonly T[],
): readonly T[] | null {
  const held = all.filter((value) => values.includes(value))
  return held.length === all.length ? null : held
}

export function selectedValues<T extends string>(
  selection: readonly T[] | null,
  all: readonly T[],
): readonly T[] {
  return selection ?? all
}

function holdsBranch(scope: DeltaLogScope, branchId: string): boolean {
  return scope.kind === 'branch' ? scope.branchId === branchId : scope.branchIds.includes(branchId)
}

/** The slot's focus while the scope holds its row's branch: a switch that takes the branch out of it drops it. */
export function focusInScope(
  focus: DeltaLogFocus | null,
  scope: DeltaLogScope | null,
): DeltaLogFocus | null {
  if (focus === null || scope === null) return null
  return holdsBranch(scope, focus.row.branchId) ? focus : null
}

/** What the tab shows in place of its rows; null while they show. A hidden focus outranks them. */
export function deltaLogEmptyState({
  slot,
  focus,
  rows,
  count,
}: {
  slot: DeltaLogSlot
  /** From `focusInScope`. */
  focus: DeltaLogFocus | null
  rows: number
  /** Null until a count lands, and after a first one that failed. */
  count: number | null
}): TabEmptyState<Delta> | null {
  if (focus !== null && focus.hiddenBy !== null) {
    return { kind: 'focus-hidden', search: focus.hiddenBy, focus: focus.row }
  }
  if (rows > 0) return null
  const othersAtDefault = deltaLogFiltersAtDefault(slot)
  // An unfiltered read that found nothing answers for the scope: a count can trail it.
  if (othersAtDefault && slot.actionId === null) return { kind: 'buffer-empty' }
  return emptyStateOf<Delta>({
    // Without a count, 1: the filters hide every row, which is true whatever the count is.
    total: count ?? 1,
    visible: rows,
    hiddenFocus: undefined,
    search: slot.search,
    actionId: slot.actionId,
    othersAtDefault,
  })
}

export function sourceOptions(): MultiSelectOption[] {
  return DELTA_SOURCES.map((value) => ({ value, label: t(`history:source.${value}`) }))
}

export function tableOptions(): MultiSelectOption[] {
  return DIFF_TABLES.map((value) => ({ value, label: deltaTableLabel(value) }))
}

export function scopeOptions(): SelectOption[] {
  return DELTA_SCOPES.map((value) => ({
    value,
    label: t(`diagnostics:deltas.filter.scopes.${value}`),
  }))
}

export function timeOptions(): SelectOption[] {
  return DELTA_TIME_RANGES.map((value) => ({
    value,
    label: t(`diagnostics:deltas.filter.times.${value}`),
  }))
}
