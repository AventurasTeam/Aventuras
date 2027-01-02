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

/** The structural floor over rows already read, and the places disabled around the scene. */
export function composeStructuralFloor(
  sourceRows: SourceRows,
  { storeEntities, sceneEntityIds, currentLocationId }: Omit<FloorReadInput, 'branchId'>,
): Omit<FloorRead, 'sourceRows'> {
  // Around the same location the prompt's map is built from, so a place the map hides stays out
  // of the `always` seat, the pools and keyword injection.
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
  return { floor, disabledPlaceIds }
}

/** The structural floor a turn would seat, with no pass behind it: no sync, no embed, no write. */
export async function readStructuralFloor(
  queryAll: QueryAll,
  input: FloorReadInput,
): Promise<FloorRead> {
  const sourceRows = await loadSourceRows(queryAll, input.branchId)
  return { ...composeStructuralFloor(sourceRows, input), sourceRows }
}
