import type { ReactNode } from 'react'

export type RowExpansion = { expanded: boolean; onExpandedChange: (expanded: boolean) => void }

export type HubRowListProps<T> = {
  items: readonly T[]
  keyOf: (item: T) => string
  renderRow: (item: T, expansion: RowExpansion | undefined) => ReactNode
  /** With `onExpandedChange`, the list holds one open row (null: none) and gives rows state. */
  expandedId?: string | null
  onExpandedChange?: (id: string | null) => void
  /**
   * One-shot: scrolled into view, then `onFocusDone`; done at once when no item has this key,
   * though not before the list's route is focused. The user's own scroll ends it too, before the
   * row is reached. On native, opening another row does as well, and after a drag
   * `onExpandedChange(null)` takes back an expansion that `onFocusDone` made.
   */
  focusId?: string | null
  onFocusDone?: () => void
  /** Rendered after the last row, inside the scroll. */
  footer?: ReactNode
}

/** Undefined unless the list holds single-open; closing a row that isn't open does nothing. */
export function rowExpansion(
  key: string,
  expandedId: string | null | undefined,
  onExpandedChange: ((id: string | null) => void) | undefined,
): RowExpansion | undefined {
  if (expandedId === undefined || onExpandedChange === undefined) return undefined
  return {
    expanded: key === expandedId,
    onExpandedChange: (expanded) => {
      if (expanded) onExpandedChange(key)
      else if (key === expandedId) onExpandedChange(null)
    },
  }
}
