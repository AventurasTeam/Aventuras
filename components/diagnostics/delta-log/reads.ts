import { db, type Delta } from '@/lib/db'
import {
  countDeltaLog,
  countDeltaLogThrough,
  loadDeltaLogPage,
  loadDeltaLookups,
  loadDeltaNameMap,
  readDeltaRow,
  readEntryPosition,
  readTurnAt,
  readTurnBoundaries,
  readTurnDeltas,
  type DeltaLogCursor,
  type DeltaLogFilters,
  type DeltaLogPage,
  type DeltaLogQuery,
  type DeltaLogScope,
  type DeltaLogTextMatch,
  type DeltaLookups,
  type DeltaNameMap,
  type DeltaRefIds,
  type TurnBoundary,
} from '@/lib/history'

export type DeltaLogReads = {
  page: (query: DeltaLogQuery) => Promise<DeltaLogPage>
  countThrough: (query: {
    scope: DeltaLogScope
    filters: DeltaLogFilters
    through: DeltaLogCursor
  }) => Promise<number>
  count: (scope: DeltaLogScope) => Promise<number>
  row: (branchId: string, id: string, text?: DeltaLogTextMatch | null) => Promise<Delta | null>
  nameMap: (branchId: string) => Promise<DeltaNameMap>
  lookups: (branchId: string, refs: DeltaRefIds) => Promise<DeltaLookups>
  turnBoundaries: (branchId: string) => Promise<TurnBoundary[]>
  turnAt: (branchId: string, entryId: string) => Promise<TurnBoundary[]>
  entryPosition: (branchId: string, entryId: string) => Promise<number | null>
  turnDeltas: (query: Parameters<typeof readTurnDeltas>[1]) => Promise<readonly Delta[]>
}

const DATABASE_READS: DeltaLogReads = {
  page: (query) => loadDeltaLogPage(db, query),
  countThrough: (query) => countDeltaLogThrough(db, query),
  count: (scope) => countDeltaLog(db, scope),
  row: (branchId, id, text) => readDeltaRow(db, branchId, id, text),
  nameMap: (branchId) => loadDeltaNameMap(db, branchId),
  lookups: (branchId, refs) => loadDeltaLookups(db, branchId, refs),
  turnBoundaries: (branchId) => readTurnBoundaries(db, branchId),
  turnAt: (branchId, entryId) => readTurnAt(db, branchId, entryId),
  entryPosition: (branchId, entryId) => readEntryPosition(db, branchId, entryId),
  turnDeltas: (query) => readTurnDeltas(db, query),
}

function noStandIn(read: keyof DeltaLogReads): () => Promise<never> {
  return () => Promise.reject(new Error(`deltaLogReads.${read} has no stand-in`))
}

let current: DeltaLogReads = DATABASE_READS

/** A module's port, not a context's: the badge also renders in a portal, which drops contexts. */
export const deltaLogReads: Readonly<DeltaLogReads> = {
  page: (query) => current.page(query),
  countThrough: (query) => current.countThrough(query),
  count: (scope) => current.count(scope),
  row: (branchId, id, text) => current.row(branchId, id, text),
  nameMap: (branchId) => current.nameMap(branchId),
  lookups: (branchId, refs) => current.lookups(branchId, refs),
  turnBoundaries: (branchId) => current.turnBoundaries(branchId),
  turnAt: (branchId, entryId) => current.turnAt(branchId, entryId),
  entryPosition: (branchId, entryId) => current.entryPosition(branchId, entryId),
  turnDeltas: (query) => current.turnDeltas(query),
}

/** Stories and tests only; no argument restores the database reads. */
export function __setDeltaLogReads(reads?: Partial<DeltaLogReads>): void {
  current =
    reads === undefined
      ? DATABASE_READS
      : {
          page: noStandIn('page'),
          countThrough: noStandIn('countThrough'),
          count: noStandIn('count'),
          row: noStandIn('row'),
          nameMap: noStandIn('nameMap'),
          lookups: noStandIn('lookups'),
          turnBoundaries: noStandIn('turnBoundaries'),
          turnAt: noStandIn('turnAt'),
          entryPosition: noStandIn('entryPosition'),
          turnDeltas: noStandIn('turnDeltas'),
          ...reads,
        }
}
