import { useCallback, useMemo, type ReactNode } from 'react'

import {
  SearchableOverlayList,
  type Row,
  type Section,
} from '@/components/ui/searchable-overlay-list'
import { Text } from '@/components/ui/text'
import { cleanTerm, normalizeTerm, searchTerm } from '@/lib/keyword-terms'
import { cn } from '@/lib/utils'

type AutocompleteProps = {
  /** Current text in the input. Controlled. */
  value: string
  /**
   * Fires on every keystroke and on commit. On commit with
   * `casingNormalization: 'canonical'`, the value updates to the
   * canonical-cased source entry.
   */
  onValueChange: (value: string) => void
  /**
   * Fires when the user commits a value — picks a suggestion, presses Enter
   * on a match, or taps the tail-create row. The committed value has already
   * been case-normalized (per `casingNormalization`) and, unless it is an
   * entry's own spelling, cleaned (`cleanTerm`).
   */
  onCommit?: (value: string) => void
  /**
   * Suggestions source. Empty / absent → no suggestions; the dropdown shows
   * only the `+ Add new` row when the user has typed something.
   */
  sourceList?: readonly string[]
  /**
   * `'canonical'` (default) — exact case-insensitive match against a source
   * entry commits in the source's canonical case (`'reiwa'` against
   * `['Reiwa']` commits `Reiwa`). Use for curated source lists.
   *
   * `'as-typed'` — preserve the user's casing on commit. Use when the source
   * list is hint-only rather than canonical (e.g., tag lists where users may
   * intentionally re-case). A case-only variant of a source entry gets its own
   * tail row after that entry; Enter still picks the entry. Accent composition
   * and spacing make no variant.
   */
  casingNormalization?: 'canonical' | 'as-typed'
  /** Customize the tail-create row label. Default: `+ Add new: "<typed>"`. */
  createTailLabel?: (typed: string) => string
  placeholder?: string
  label?: string
  disabled?: boolean
  /**
   * When provided alongside `disabled`, surfaces as the browser-native
   * `title` tooltip on web.
   */
  disabledReason?: string
  /** Marks the input invalid for ARIA + visual error styling. */
  'aria-invalid'?: boolean | 'true' | 'false'
  className?: string
}

type AutocompleteRowData = { label: string; commitValue: string; isTail: boolean }

function defaultTailLabel(typed: string): string {
  return `+ Add new: "${typed}"`
}

// An entry commits in its own spelling, which `canonical` also gives a case variant of it;
// anything else as a term is stored.
function normalizeCommit(
  raw: string,
  sourceList: readonly string[],
  mode: 'canonical' | 'as-typed',
): string | null {
  const typed = cleanTerm(raw)
  if (!typed) return null
  if (sourceList.includes(raw)) return raw
  if (mode === 'as-typed') return typed
  const key = normalizeTerm(raw)
  return sourceList.find((s) => normalizeTerm(s) === key) ?? typed
}

function renderAutocompleteRow(row: Row<AutocompleteRowData>): ReactNode {
  return (
    <Text className={cn('text-sm', row.data.isTail ? 'text-fg-secondary' : 'text-fg-primary')}>
      {row.data.label}
    </Text>
  )
}

export function Autocomplete({
  value,
  onValueChange,
  onCommit,
  sourceList = [],
  casingNormalization = 'canonical',
  createTailLabel = defaultTailLabel,
  placeholder,
  label,
  disabled,
  disabledReason,
  'aria-invalid': ariaInvalid,
  className,
}: AutocompleteProps) {
  const sections = useMemo<Section<AutocompleteRowData>[]>(() => {
    const trimmed = value.trim()
    const typed = cleanTerm(value)
    const key = normalizeTerm(value)
    let suggestions: string[]
    if (sourceList.length === 0) {
      suggestions = []
    } else if (!trimmed) {
      suggestions = Array.from(sourceList)
    } else {
      // An exact match ranks first, same case before any case, so Enter on a whole entry commits
      // it rather than a longer one containing it. The sort is stable: source order within a rank.
      const needle = searchTerm(trimmed)
      const rank = (s: string) => (cleanTerm(s) === typed ? 0 : searchTerm(s) === needle ? 1 : 2)
      suggestions = sourceList
        .filter((s) => searchTerm(s).includes(needle))
        .sort((a, b) => rank(a) - rank(b))
    }
    // as-typed counts only a same-case entry as a match, so re-casing one is a deliberate pick.
    const matched =
      casingNormalization === 'as-typed'
        ? sourceList.some((s) => cleanTerm(s) === typed)
        : sourceList.some((s) => normalizeTerm(s) === key)
    const showTail = trimmed.length > 0 && !matched
    const rows: Row<AutocompleteRowData>[] = suggestions.map((s) => ({
      id: s,
      data: { label: s, commitValue: s, isTail: false },
    }))
    if (showTail) {
      rows.push({
        id: '__tail__',
        data: { label: createTailLabel(trimmed), commitValue: trimmed, isTail: true },
      })
    }
    return [{ id: 'main', rows }]
  }, [value, sourceList, casingNormalization, createTailLabel])

  const handleActivate = useCallback(
    (row: Row<AutocompleteRowData>) => {
      const final = normalizeCommit(row.data.commitValue, sourceList, casingNormalization)
      if (final == null) return
      if (final !== value) onValueChange(final)
      onCommit?.(final)
    },
    [sourceList, casingNormalization, value, onValueChange, onCommit],
  )

  return (
    <SearchableOverlayList<AutocompleteRowData>
      searchPlacement="as-trigger"
      valueLabel={value}
      sections={sections}
      onQueryChange={onValueChange}
      onActivate={handleActivate}
      onClear={() => onValueChange('')}
      searchPlaceholder={placeholder}
      ariaLabel={label ?? placeholder}
      disabled={disabled}
      disabledReason={disabledReason}
      aria-invalid={ariaInvalid}
      className={className}
      renderRow={renderAutocompleteRow}
    />
  )
}

export type { AutocompleteProps }
