import { useMemo } from 'react'

import type { DeltaNameMap } from '@/lib/history'

import { deltaLogReads } from './reads'

/** Loads the maps of the branches asked for, each once; rejects if one of them fails. */
export type DeltaNameMaps = (
  branchIds: readonly string[],
) => Promise<ReadonlyMap<string, DeltaNameMap>>

// `_version` only makes a refresh a new set, so no map outlives the version it was read under.
function nameMapsAt(_version: number): DeltaNameMaps {
  const loads = new Map<string, Promise<DeltaNameMap>>()
  const load = (branchId: string): Promise<DeltaNameMap> => {
    const held = loads.get(branchId)
    if (held !== undefined) return held
    const started = deltaLogReads.nameMap(branchId)
    loads.set(branchId, started)
    // Forgotten, so the next read of the list loads it again.
    started.catch(() => loads.delete(branchId))
    return started
  }
  return async (branchIds) =>
    new Map(
      await Promise.all(
        branchIds.map(async (branchId) => [branchId, await load(branchId)] as const),
      ),
    )
}

/** Changes identity with `version` alone. */
export function useDeltaNameMaps(version: number): DeltaNameMaps {
  return useMemo(() => nameMapsAt(version), [version])
}
