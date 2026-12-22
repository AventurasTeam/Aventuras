import { and, desc, eq, inArray } from 'drizzle-orm'

import { storyEntries, type DbCtx } from '@/lib/db'

/**
 * The branch's head narrative entry (observability.md → Anchor attribution): its newest `opening`
 * or `ai_reply`, or undefined when it has none. A failed read throws; the caller fails open.
 */
export async function readHeadEntryId(
  db: DbCtx['db'],
  branchId: string,
): Promise<string | undefined> {
  const [head] = await db
    .select({ id: storyEntries.id })
    .from(storyEntries)
    .where(
      and(eq(storyEntries.branchId, branchId), inArray(storyEntries.kind, ['opening', 'ai_reply'])),
    )
    .orderBy(desc(storyEntries.position), desc(storyEntries.createdAt))
    .limit(1)
  return head?.id
}
