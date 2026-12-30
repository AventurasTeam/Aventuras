import { useCallback, useMemo, useState } from 'react'

import type { Row, SearchableOverlayListProps, Section } from './searchable-overlay-list'

function flattenEnabled<T>(sections: Section<T>[]): Row<T>[] {
  const out: Row<T>[] = []
  for (const s of sections) for (const r of s.rows) if (!r.disabled) out.push(r)
  return out
}

/**
 * The enabled row closest to `rowId` in the flattened sections, the following one on a tie; null
 * when `rowId` isn't listed or no row is enabled.
 */
export function nearestEnabledRowId<T>(sections: Section<T>[], rowId: string): string | null {
  const rows = sections.flatMap((section) => section.rows)
  const at = rows.findIndex((row) => row.id === rowId)
  if (at === -1) return null
  for (let distance = 1; distance < rows.length; distance++) {
    for (const index of [at + distance, at - distance]) {
      const row = rows[index]
      if (row !== undefined && !row.disabled) return row.id
    }
  }
  return null
}

type SearchableListProps<T> = Pick<
  SearchableOverlayListProps<T>,
  'onQueryChange' | 'sections' | 'valueLabel' | 'searchPlacement'
>

/** Query and keyboard-highlight state, shared by the substrate's two shapes. */
export function useSearchableList<T>(props: SearchableListProps<T>, initialQuery = '') {
  const { onQueryChange, sections, valueLabel, searchPlacement } = props

  const [query, setQueryState] = useState(initialQuery)
  const setQuery = useCallback(
    (next: string) => {
      setQueryState(next)
      onQueryChange(next)
    },
    [onQueryChange],
  )

  const enabledRows = useMemo(() => flattenEnabled(sections), [sections])
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  // Bumped by the user's own highlight moves only, which the list scrolls into view; a re-anchor
  // after a refresh drops the row must not drag a hand-scrolled list back.
  const [highlightScrollKey, setHighlightScrollKey] = useState(0)
  const followHighlight = useCallback(() => setHighlightScrollKey((key) => key + 1), [])

  // Auto-highlight rule: a changed query highlights the first enabled row, an emptied one nothing.
  // On the change alone, or any other render would undo the user's own arrow keys. It starts empty,
  // so a seeded query highlights as a typed one does. While rendering, not in an effect: an Enter
  // that comes before one ran would pick by the text before the last key.
  const [highlightedFor, setHighlightedFor] = useState('')
  if (highlightedFor !== query) {
    setHighlightedFor(query)
    const first = query === '' ? undefined : enabledRows[0]
    setHighlightedId(first?.id ?? null)
    if (first !== undefined) followHighlight()
  } else if (highlightedId != null && !enabledRows.some((r) => r.id === highlightedId)) {
    // Sections changed: a highlighted row gone disabled hands the highlight to its nearest enabled
    // neighbour (In-flight gating); one gone from the list re-anchors on the first enabled row.
    setHighlightedId(nearestEnabledRowId(sections, highlightedId) ?? enabledRows[0]?.id ?? null)
  }

  const moveHighlight = useCallback(
    (direction: 1 | -1) => {
      if (enabledRows.length === 0) return
      followHighlight()
      if (highlightedId == null) {
        setHighlightedId(
          direction === 1 ? enabledRows[0]!.id : enabledRows[enabledRows.length - 1]!.id,
        )
        return
      }
      const idx = enabledRows.findIndex((r) => r.id === highlightedId)
      const next = Math.min(Math.max(idx + direction, 0), enabledRows.length - 1)
      setHighlightedId(enabledRows[next]!.id)
    },
    [enabledRows, highlightedId, followHighlight],
  )

  const resetOnOpen = useCallback(() => {
    // in-overlay opens with an empty query; as-trigger seeds from valueLabel.
    const seed = searchPlacement === 'as-trigger' ? (valueLabel ?? '') : ''
    setQueryState(seed)
    onQueryChange(seed)
    setHighlightedId(null)
  }, [searchPlacement, valueLabel, onQueryChange])

  const resetOnClose = useCallback(() => {
    // Mirrors resetOnOpen: as-trigger combobox closes back to the committed value
    // (otherwise the consumer that wired onQueryChange→onValueChange would receive a
    // spurious '' that wipes the freshly-picked value — the mobile-only Autocomplete bug).
    // in-overlay (Picker / ActionsMenu) keeps the empty-on-close behavior since their
    // onQueryChange is a filter setter, separate from the committed value.
    const seed = searchPlacement === 'as-trigger' ? (valueLabel ?? '') : ''
    setQueryState(seed)
    onQueryChange(seed)
    setHighlightedId(null)
  }, [searchPlacement, valueLabel, onQueryChange])

  return {
    query,
    setQuery,
    enabledRows,
    highlightedId,
    highlightScrollKey,
    setHighlightedId,
    moveHighlight,
    resetOnOpen,
    resetOnClose,
  }
}
