import type { Entity } from '@/lib/db'
import { placeModes } from '@/lib/world'

import { buildStructuralFloor, type StructuralFloor } from './pools'
import { loadSourceRows, type SourceRows } from './source-rows'
import type { QueryAll } from './types'

export type FloorReadInput = {
  branchId: string
  /** The branch's rows with their state, which the source rows leave out. */
  storeEntities: readonly Entity[]
  sceneEntityIds: readonly string[]
  currentLocationId: string | null
}

export type FloorRead = {
  floor: StructuralFloor
  sourceRows: SourceRows
  disabledPlaceIds: ReadonlySet<string>
}

/**
 * The structural floor a turn would seat, with no pass behind it: no sync, no embed, no write.
 * Composed as runRetrieval composes its own; floor-read.test.ts holds the two equal.
 */
export async function readStructuralFloor(
  queryAll: QueryAll,
  input: FloorReadInput,
): Promise<FloorRead> {
  const { branchId, storeEntities, sceneEntityIds, currentLocationId } = input
  const sourceRows = await loadSourceRows(queryAll, branchId)
  const modes = placeModes(storeEntities, currentLocationId)
  const disabledPlaceIds = new Set(
    storeEntities.filter((e) => e.kind === 'location' && modes.isDisabled(e.id)).map((e) => e.id),
  )
  const floor = buildStructuralFloor({
    entities: sourceRows.entities,
    storeEntities,
    lore: sourceRows.lore,
    threads: sourceRows.threads,
    sceneEntityIds,
    currentLocationId,
    disabledPlaceIds,
  })
  return { floor, sourceRows, disabledPlaceIds }
}
