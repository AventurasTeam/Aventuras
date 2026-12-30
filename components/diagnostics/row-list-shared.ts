import { memo, type ReactNode } from 'react'

export type RowExpansion = { expanded: boolean; onExpandedChange: (expanded: boolean) => void }

/** With both, the list holds one open row (null: none) and gives rows state. Else the host does. */
export type ExpansionProps =
  | { expandedId: string | null; onExpandedChange: (id: string | null) => void; openKeys?: never }
  | {
      expandedId?: never
      onExpandedChange?: never
      /**
       * Rows the host holds open itself, each key once, compared by member. Web keeps them
       * mounted and re-measures one that closes. Native ignores them: rows arriving above can
       * unmount an open one there.
       */
      openKeys?: readonly string[]
    }

export type FocusProps =
  | {
      /**
       * One-shot: scrolled into view, then `onFocusDone`; done at once when no item has this key,
       * though not before the list's route is focused. The user's own scroll ends it too, before
       * the row is reached, and so does a search that can't reach it. On native, opening another
       * row does as well where the list holds the open one, and after a drag or a search given up
       * `onExpandedChange(null)` takes back an expansion that `onFocusDone` made.
       */
      focusId: string | null
      onFocusDone: () => void
    }
  | { focusId?: never; onFocusDone?: never }

export type HubRowListProps<T> = {
  items: readonly T[]
  keyOf: (item: T) => string
  renderRow: (item: T, expansion: RowExpansion | undefined) => ReactNode
  /** Rendered after the last row, inside the scroll. */
  footer?: ReactNode
} & ExpansionProps &
  FocusProps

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

type ListRowProps<T> = {
  rowKey: string
  item: T
  /** Undefined unless the list holds single-open. */
  expanded: boolean | undefined
  onExpandedChange: (id: string | null) => void
  renderRow: HubRowListProps<T>['renderRow']
}

/** Memoized: the list renders every mounted row per insert, and an open row's body is costly. */
export const ListRow = memo(function ListRow<T>({
  rowKey,
  item,
  expanded,
  onExpandedChange,
  renderRow,
}: ListRowProps<T>) {
  const expandedId = expanded === undefined ? undefined : expanded ? rowKey : null
  return renderRow(item, rowExpansion(rowKey, expandedId, onExpandedChange))
}) as <T>(props: ListRowProps<T>) => ReactNode
