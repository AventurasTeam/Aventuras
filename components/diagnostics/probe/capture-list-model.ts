import type { CaptureColumns, CaptureSummary } from '@/lib/probe'
import type { ProbeFilter, ProbeSort } from '@/lib/stores'

const KEEPS: Readonly<Record<ProbeFilter, (row: CaptureColumns) => boolean>> = {
  all: () => true,
  failed: (row) => row.failureReason !== null,
  deep: (row) => row.captureMode === 'deep',
}

/** What a sort ranks by, largest first; null for a row whose summary can't say. */
type Measure = (row: CaptureColumns) => number | null

const fromSummary =
  (measure: (summary: CaptureSummary) => number): Measure =>
  ({ summary }) =>
    summary.state === 'readable' ? measure(summary.summary) : null

const MEASURES: Readonly<Record<ProbeSort, Measure>> = {
  newest: () => 0,
  tokens: fromSummary((summary) => summary.tokens_used),
  skipped: fromSummary((summary) => summary.skipped_for_budget),
  size: (row) => row.storedSize,
}

function largestFirst(a: number | null, b: number | null): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null)
  return b - a
}

// The list read's own order: `captured_at`, then `id`.
function newestFirst(a: CaptureColumns, b: CaptureColumns): number {
  if (a.capturedAt !== b.capturedAt) return b.capturedAt - a.capturedAt
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/**
 * The rows the filter keeps, in the sort's order; ties fall to newest first. A row whose summary
 * can't be read is filtered and sorted by its columns, and is last where a sort needs the summary.
 */
export function visibleCaptures(
  rows: readonly CaptureColumns[],
  filter: ProbeFilter,
  sort: ProbeSort,
): readonly CaptureColumns[] {
  const measure = MEASURES[sort]
  return rows
    .filter(KEEPS[filter])
    .sort((a, b) => largestFirst(measure(a), measure(b)) || newestFirst(a, b))
}
