import { and, asc, eq, ne, sql } from 'drizzle-orm'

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

/** The branch's entries by position, `system` ones aside. */
export async function readTurnBoundaries(
  db: DbCtx['db'],
  branchId: string,
): Promise<TurnBoundary[]> {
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
    .where(and(eq(storyEntries.branchId, branchId), ne(storyEntries.kind, 'system')))
    .orderBy(asc(storyEntries.position))
}
