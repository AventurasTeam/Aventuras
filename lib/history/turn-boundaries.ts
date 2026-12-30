import { and, asc, eq, gte, ne, sql, type SQL } from 'drizzle-orm'

import { deltas, storyEntries, type DbCtx } from '@/lib/db'

/** An entry's place in the story and in the log. */
export type TurnBoundary = {
  entryId: string
  position: number
  kind: 'opening' | 'user_action' | 'ai_reply'
  /** Its create delta's log position; null for the opening, which has none. */
  createPosition: number | null
  /** Its create delta's action id; null for the opening. */
  createActionId: string | null
}

function selectBoundaries(db: DbCtx['db'], branchId: string, from?: SQL) {
  return db
    .select({
      entryId: storyEntries.id,
      position: storyEntries.position,
      // The filter below leaves `system` out, which the column's own type can't say.
      kind: sql<TurnBoundary['kind']>`${storyEntries.kind}`,
      createPosition: deltas.logPosition,
      createActionId: deltas.actionId,
    })
    .from(storyEntries)
    .leftJoin(
      deltas,
      and(
        eq(deltas.branchId, storyEntries.branchId),
        eq(deltas.targetId, storyEntries.id),
        eq(deltas.targetTable, 'story_entries'),
        eq(deltas.op, 'create'),
      ),
    )
    .where(and(eq(storyEntries.branchId, branchId), ne(storyEntries.kind, 'system'), from))
    .orderBy(asc(storyEntries.position))
}

function selectPosition(db: DbCtx['db'], branchId: string, entryId: string) {
  return db
    .select({ position: storyEntries.position })
    .from(storyEntries)
    .where(
      and(
        eq(storyEntries.branchId, branchId),
        eq(storyEntries.id, entryId),
        ne(storyEntries.kind, 'system'),
      ),
    )
}

/** The branch's entries by position, `system` ones aside. */
export async function readTurnBoundaries(
  db: DbCtx['db'],
  branchId: string,
): Promise<TurnBoundary[]> {
  return selectBoundaries(db, branchId)
}

/**
 * The entry and the one after it, `system` ones aside. Empty for a `system` entry and for one the
 * branch doesn't hold.
 */
export async function readTurnAt(
  db: DbCtx['db'],
  branchId: string,
  entryId: string,
): Promise<TurnBoundary[]> {
  const from = gte(storyEntries.position, selectPosition(db, branchId, entryId))
  return selectBoundaries(db, branchId, from).limit(2)
}

/** Null for a `system` entry and for one the branch doesn't hold. */
export async function readEntryPosition(
  db: DbCtx['db'],
  branchId: string,
  entryId: string,
): Promise<number | null> {
  const [row] = await selectPosition(db, branchId, entryId)
  return row?.position ?? null
}
