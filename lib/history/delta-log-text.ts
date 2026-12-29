import { searchTerm } from '@/lib/keyword-terms'

import type { DeltaLogTarget, DeltaLogTextMatch } from './delta-log-query'
import { deltaTableLabel } from './delta-target-names'
import type { DeltaNameMap } from './delta-target-rows'
import { fieldPathsMatching, type DiffTable } from './field-labels'
import { DIFF_TABLES } from './prose-fields'

/**
 * What a typed text matches, on any part of a name, where World matches word starts
 * (diagnostics.md → Filters (Delta log)). Null for a blank text. `maps` is keyed by branch id.
 */
export function matchDeltaLogText(
  text: string,
  maps: ReadonlyMap<string, DeltaNameMap>,
): DeltaLogTextMatch | null {
  const needle = searchTerm(text)
  if (needle === '') return null
  const holds = (name: string) => searchTerm(name).includes(needle)

  const tables = DIFF_TABLES.filter((table) => holds(deltaTableLabel(table)))
  const targets: DeltaLogTarget[] = []
  for (const [branchId, map] of maps)
    for (const { table, id, name } of map)
      if (!tables.includes(table) && holds(name)) targets.push({ branchId, table, id })

  const paths: Partial<Record<DiffTable, readonly string[]>> = {}
  for (const table of DIFF_TABLES) {
    const matching = fieldPathsMatching(table, text)
    if (matching.length > 0) paths[table] = matching
  }
  return { tables, targets, paths }
}
