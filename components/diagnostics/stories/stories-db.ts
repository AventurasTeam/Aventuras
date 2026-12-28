import type { rehydrateStories } from '@/lib/stores'

/**
 * Stands in for `db` in `rehydrateStories`, which is the stories store's only way in: a story has
 * no database to read rows from. A field a row leaves out reads as null, and its status as active.
 */
export function storiesDb(
  rows: readonly {
    id: string
    title: string
    status?: 'draft' | 'active' | 'archived'
    lastOpenedAt?: number | null
    currentBranchId?: string | null
    settings?: unknown
  }[],
): Parameters<typeof rehydrateStories>[0] {
  const read = rows.map((row) => ({
    ...row,
    status: row.status ?? 'active',
    lastOpenedAt: row.lastOpenedAt ?? null,
    currentBranchId: row.currentBranchId ?? null,
    settings: row.settings ?? null,
    tags: [],
    tagsUnreadable: false,
  }))
  const db = { select: () => ({ from: () => Promise.resolve(read) }) }
  return db as unknown as Parameters<typeof rehydrateStories>[0]
}
