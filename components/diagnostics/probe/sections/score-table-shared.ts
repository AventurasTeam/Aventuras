import type { ReactNode, Ref } from 'react'

export type ScoreColumn<R> = {
  id: string
  header: string
  /** At font scale 1; the native half multiplies by the font scale. */
  width: number
  align: 'start' | 'end'
  /** A string is drawn on one line. Any other node takes its text's size and tone from the row. */
  cell: (row: R) => ReactNode
}

export type ScoreTableHandle = { focusRow: (key: string) => void }

export type ScoreTableProps<R> = {
  /** The table's accessible name. */
  label: string
  rows: readonly R[]
  rowKey: (row: R) => string
  /** The fixed first column. */
  name: { header: string; cell: (row: R) => ReactNode }
  /** The scrolled columns, in order. */
  columns: readonly ScoreColumn<R>[]
  /** Leading scrolled columns that fit beside the name before any scroll. Default 2. */
  leadColumns?: number
  /** A row's spoken name on Android, and its button's name on web. */
  rowLabel: (row: R) => string
  onRowPress: (row: R) => void
  /** Stays mounted while scrolled out of the window. */
  openRowKey?: string | null
  muted?: (row: R) => boolean
  /** A change returns the rows to the top and keeps the sideways offset. */
  resetKey?: string
  /** Fills the row area when `rows` is empty; the header row stays. */
  empty?: ReactNode
  ref?: Ref<ScoreTableHandle>
  testID?: string
}

export const NAME_MIN_WIDTH = 96
export const NAME_MAX_WIDTH = 280
export const NARROW_TABLE_BELOW = 640

// touch.md's phone floor. By the container: a tablet can put a panel beside the table.
const NARROW_ROW_HEIGHT = 44
const ROW_HEIGHT = 28

/** What the leading columns leave of the container, within the name's bounds. */
export function nameWidth(
  container: number,
  columns: readonly { width: number }[],
  leadColumns: number,
  scale = 1,
): number {
  if (container <= 0) return 0
  const lead = columns.slice(0, leadColumns).reduce((sum, { width }) => sum + width * scale, 0)
  return Math.min(NAME_MAX_WIDTH, Math.max(NAME_MIN_WIDTH, container - lead))
}

/** One number for a row's style and for the list's maths. Not narrow, the header row's too. */
export function rowHeightOf(narrow: boolean, scale = 1): number {
  // A small font doesn't lower the tap floor.
  return narrow ? NARROW_ROW_HEIGHT * Math.max(1, scale) : ROW_HEIGHT * scale
}
