/** `list` without `value` where it holds it, else with `value` added: a filter chip's press. */
export function toggled<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
}

/** Whether two selections, neither holding a value twice, hold the same ones in any order. */
export function sameMembers<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((value) => b.includes(value))
}

/** Newest first, over a buffer in arrival order: a tie goes to the row that arrived later. */
export function newestFirst<T>(rows: readonly T[], timeOf: (row: T) => number): readonly T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => timeOf(b.row) - timeOf(a.row) || b.index - a.index)
    .map(({ row }) => row)
}

export type TabEmptyState<T> =
  | { kind: 'buffer-empty' }
  | { kind: 'focus-hidden'; search: string; focus: T }
  | { kind: 'filters-with-tag'; actionId: string; othersAtDefault: boolean }
  | { kind: 'filters' }

/** What a tab shows in place of its rows; null while the rows show. */
export function emptyStateOf<T>({
  total,
  visible,
  hiddenFocus,
  search,
  actionId,
  othersAtDefault,
}: {
  total: number
  visible: number
  /** The arrival's focus row, when the typed text, by itself, hides it. */
  hiddenFocus: T | undefined
  search: string
  /** The Turn tag. */
  actionId: string | null
  /** Every filter but the Turn tag at its default. */
  othersAtDefault: boolean
}): TabEmptyState<T> | null {
  if (total === 0) return { kind: 'buffer-empty' }
  if (hiddenFocus !== undefined) return { kind: 'focus-hidden', search, focus: hiddenFocus }
  if (visible > 0) return null
  if (actionId === null) return { kind: 'filters' }
  return { kind: 'filters-with-tag', actionId, othersAtDefault }
}
