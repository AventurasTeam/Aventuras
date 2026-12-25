import { useEffect } from 'react'

import type { Delta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { DiffCacheEntry } from '@/lib/history'

/** An update row whose walked entry holds a value of the wrong type at `path`. */
export type MistypedRow = { entry: DiffCacheEntry; delta: Delta; path: string }

// Keyed on the cache's own entry: one warn per walk result, through re-renders and remounts.
const warnedMistyped = new WeakSet<DiffCacheEntry>()

/** Never while rendering: the Logs tab may be mounted. */
export function warnMistyped({ entry, delta, path }: MistypedRow): void {
  if (warnedMistyped.has(entry)) return
  warnedMistyped.add(entry)
  logger.warn('history.diff_prose_mistyped', {
    branchId: delta.branchId,
    deltaId: delta.id,
    path,
  })
}

export function useMistypedWarnings(found: readonly MistypedRow[]): void {
  useEffect(() => {
    for (const row of found) warnMistyped(row)
  }, [found])
}
