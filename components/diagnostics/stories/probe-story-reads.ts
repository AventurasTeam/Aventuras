import type {
  CaptureColumns,
  CapturePointer,
  CaptureRef,
  CaptureRow,
  StoryCaptureTotals,
} from '@/lib/probe'

import type { ProbeReads } from '../probe/reads'

// The real reads' order: `captured_at`, then `id`, both descending. `latestForEntry` really goes by
// the order written, which no story's clock tells apart.
function newestFirst(a: CaptureColumns, b: CaptureColumns): number {
  if (a.capturedAt !== b.capturedAt) return b.capturedAt - a.capturedAt
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

function pointerOf(row: CaptureColumns | undefined): CapturePointer | null {
  if (row === undefined || row.summary.state !== 'readable') return null
  const { chapter_number, entry_number } = row.summary.summary
  return { chapterNumber: chapter_number, entryNumber: entry_number }
}

function newestRef(rows: readonly CaptureColumns[]): CaptureRef | null {
  const newest = [...rows].sort(newestFirst).at(0)
  if (newest === undefined) return null
  const { branchId, id, targetEntryId } = newest
  return { branchId, id, targetEntryId }
}

function totalsOf(rows: readonly CaptureColumns[]): StoryCaptureTotals {
  const byBranch = new Map<string, { count: number; storedBytes: number }>()
  let storedBytes = 0
  for (const { branchId, storedSize } of rows) {
    const branch = byBranch.get(branchId) ?? { count: 0, storedBytes: 0 }
    byBranch.set(branchId, {
      count: branch.count + 1,
      storedBytes: branch.storedBytes + storedSize,
    })
    storedBytes += storedSize
  }
  const ordered = [...rows].sort(newestFirst)
  return {
    count: rows.length,
    storedBytes,
    byBranch,
    oldest: pointerOf(ordered.at(-1)),
    newest: pointerOf(ordered.at(0)),
  }
}

/**
 * The probe's reads over one story's captures, for stories and tests, which have no database.
 * Never raises the capture signal: a play that changes rows calls `capturesChanged()` itself.
 */
export function createProbeStoryReads(initial: readonly CaptureColumns[]): {
  reads: ProbeReads
  setRows: (rows: readonly CaptureColumns[]) => void
  addRow: (row: CaptureColumns) => void
  deleteRow: (captureId: string) => void
  /** The raw `captureQuery` row served for the id on the branch it names; null serves no row. */
  setCapture: (captureId: string, row: CaptureRow | null) => void
  setFailing: (read: keyof ProbeReads, failing: boolean) => void
  /** How often each read was asked, the failed ones included. */
  calls: Readonly<Record<keyof ProbeReads, number>>
} {
  let rows = initial
  const raw = new Map<string, CaptureRow | null>()
  const failing = new Set<keyof ProbeReads>()
  const calls = { list: 0, totals: 0, capture: 0, exists: 0, byAction: 0, latestForEntry: 0 }

  const answer = async <T>(read: keyof ProbeReads, from: () => T): Promise<T> => {
    calls[read] += 1
    if (failing.has(read)) throw new Error('the story database is closed')
    return from()
  }
  const listed = (branchId: string, id: string) =>
    rows.some((row) => row.branchId === branchId && row.id === id)
  const setRows = (next: readonly CaptureColumns[]) => {
    rows = next
    for (const id of [...raw.keys()]) {
      if (!next.some((row) => row.id === id)) raw.delete(id)
    }
  }

  return {
    reads: {
      list: (branchId) =>
        answer('list', () => rows.filter((row) => row.branchId === branchId).sort(newestFirst)),
      // Every row held is the story's, whichever story asks.
      totals: () => answer('totals', () => totalsOf(rows)),
      capture: (branchId, id) =>
        answer('capture', () => {
          const row = raw.get(id)
          // The row's second column is its branch.
          if (row === null || row?.[1] === branchId) return row
          if (!listed(branchId, id)) return null
          throw new Error(`the story reads hold no captureQuery row for ${id}: use setCapture`)
        }),
      exists: (branchId, id) =>
        answer('exists', () => listed(branchId, id) || raw.get(id)?.[1] === branchId),
      // Both look among the cards: a raw row without one is never found.
      byAction: (_storyId, actionId) =>
        answer('byAction', () => newestRef(rows.filter((row) => row.actionId === actionId))),
      latestForEntry: (branchId, entryId) =>
        answer('latestForEntry', () =>
          newestRef(
            rows.filter((row) => row.branchId === branchId && row.targetEntryId === entryId),
          ),
        ),
    },
    setRows,
    addRow: (row) => {
      rows = [...rows, row]
    },
    deleteRow: (captureId) => {
      rows = rows.filter((row) => row.id !== captureId)
      raw.delete(captureId)
    },
    setCapture: (captureId, row) => {
      raw.set(captureId, row)
    },
    setFailing: (read, next) => {
      if (next) failing.add(read)
      else failing.delete(read)
    },
    calls,
  }
}
