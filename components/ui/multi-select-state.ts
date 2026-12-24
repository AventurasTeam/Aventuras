import type { ReactElement } from 'react'

export type MultiSelectOption = {
  value: string
  label?: string
  disabled?: boolean
  /** Drawn before the label in the option's row (a severity dot); the label alone names the row. */
  leading?: ReactElement
}

export type SelectionState =
  | { kind: 'all' }
  | { kind: 'none' }
  | { kind: 'partial'; selectedCount: number; total: number }

export function normalizeSelection(
  selected: ReadonlySet<string> | readonly string[],
  options: readonly MultiSelectOption[],
): Set<string> {
  const optionValues = new Set(options.map((o) => o.value))
  const source = selected instanceof Set ? Array.from(selected) : selected
  const result = new Set<string>()
  for (const value of source) {
    if (optionValues.has(value)) result.add(value)
  }
  return result
}

export function computeSelectionState(
  selected: ReadonlySet<string>,
  options: readonly MultiSelectOption[],
): SelectionState {
  const total = options.length
  let selectedCount = 0
  for (const option of options) {
    if (selected.has(option.value)) selectedCount++
  }
  // First, so that no options at all reads `all`: nothing is filtered out.
  if (selectedCount === total) return { kind: 'all' }
  if (selectedCount === 0) return { kind: 'none' }
  return { kind: 'partial', selectedCount, total }
}

export function selectionLabel(state: SelectionState): string {
  if (state.kind === 'all') return 'all'
  if (state.kind === 'none') return 'none'
  return `${state.selectedCount} of ${state.total}`
}

export function toggleValue(selected: ReadonlySet<string>, value: string): Set<string> {
  const next = new Set(selected)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

export function selectAll(options: readonly MultiSelectOption[]): Set<string> {
  return new Set(options.map((o) => o.value))
}

export function clearAll(): Set<string> {
  return new Set()
}
