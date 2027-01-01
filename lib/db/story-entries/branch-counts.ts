import { and, count, eq, ne } from 'drizzle-orm'

import type { DbCtx } from '../types'
import { chapters, storyEntries } from './story-entries.table'

export type BranchCounts = { entries: number; chapters: number }

/** The branch's entries but `system` ones, and its closed chapters; zeros for an unknown branch. */
export async function readBranchCounts(branchId: string, db: DbCtx['db']): Promise<BranchCounts> {
  const [[entryRow], [chapterRow]] = await Promise.all([
    db
      .select({ n: count() })
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, branchId), ne(storyEntries.kind, 'system'))),
    db.select({ n: count() }).from(chapters).where(eq(chapters.branchId, branchId)),
  ])
  return { entries: entryRow?.n ?? 0, chapters: chapterRow?.n ?? 0 }
}
