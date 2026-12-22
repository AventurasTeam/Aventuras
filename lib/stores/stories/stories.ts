import { eq, getTableColumns, sql, type SQL } from 'drizzle-orm'
import type { AnySQLiteColumn, BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import {
  chapters,
  stories,
  type Story as StoryRow,
  type StoryDefinition,
  type StorySettings,
  type dbSchema,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'

export type OpenFailureKind = 'definition-corrupt' | 'settings-corrupt'
export type OpenFailure = { storyId: string; kind: OpenFailureKind }

type StoriesSnapshot = {
  rows: readonly StoryRow[]
  openFailures: Readonly<Record<string, OpenFailureKind>>
}

type StoriesState = StoriesSnapshot & {
  apply: (rows: StoryRow[]) => void
  setOpenFailure: (failure: OpenFailure) => void
  clearOpenFailure: (storyId: string, expectedKind?: OpenFailureKind) => void
  __reset: () => void
}

const store = createStore<StoriesState>()((set) => ({
  rows: [],
  openFailures: {},
  apply: (rows) =>
    set((s) => {
      const storyIds = new Set(rows.map((row) => row.id))
      const failureEntries = Object.entries(s.openFailures)
      const retainedFailures = failureEntries.filter(([storyId]) => storyIds.has(storyId))
      const openFailures =
        retainedFailures.length === failureEntries.length
          ? s.openFailures
          : Object.fromEntries(retainedFailures)
      return { rows, openFailures }
    }),
  setOpenFailure: ({ storyId, kind }) =>
    set((s) => ({ openFailures: { ...s.openFailures, [storyId]: kind } })),
  clearOpenFailure: (storyId, expectedKind) =>
    set((s) => {
      const currentKind = s.openFailures[storyId]
      if (
        currentKind === undefined ||
        (expectedKind !== undefined && currentKind !== expectedKind)
      ) {
        return s
      }
      const next = { ...s.openFailures }
      delete next[storyId]
      return { openFailures: next }
    }),
  __reset: () => set({ rows: [], openFailures: {} }),
}))

function useStories<T>(selector: (s: StoriesSnapshot) => T): T {
  return useStore(store, selector as (s: StoriesState) => T)
}

function getStories(): StoriesSnapshot {
  const s = store.getState()
  return { rows: s.rows, openFailures: s.openFailures }
}

type Db = BaseSQLiteDatabase<'async' | 'sync', unknown, typeof dbSchema>

// json_valid first: the column's JSON mapper throws on a malformed blob, failing every row's read.
// A malformed blob reads as `malformed` instead.
function readableJson<T>(column: AnySQLiteColumn, malformed: SQL): SQL<T | null> {
  return sql`CASE WHEN json_valid(${column}) THEN ${column} WHEN ${column} IS NOT NULL THEN ${malformed} END`.mapWith(
    (text: string): T | null => JSON.parse(text) as T,
  )
}

const storyRowColumns = {
  ...getTableColumns(stories),
  definition: readableJson<StoryDefinition>(stories.definition, sql`NULL`),
  // Fails the schema as any corrupt blob does; NULL would read as a draft not yet given settings.
  settings: readableJson<StorySettings>(stories.settings, sql`'{}'`),
  // Tags have no recovery to badge: a malformed list reads as none, logged below.
  tags: sql`CASE WHEN json_valid(${stories.tags}) THEN ${stories.tags} ELSE '[]' END`.mapWith(
    stories.tags,
  ),
  tagsUnreadable: sql<boolean>`NOT json_valid(${stories.tags})`.mapWith(Boolean),
}

/** Re-read story rows from the caller-supplied DB and apply them — keeps the store a pure function
 *  of SQLite. Takes `db` so a write and its re-hydrate hit the same instance (test isolation). */
export async function rehydrateStories(db: Db): Promise<boolean> {
  try {
    const rows = await db.select(storyRowColumns).from(stories)
    store.getState().apply(
      rows.map(({ tagsUnreadable, ...row }) => {
        if (tagsUnreadable) logger.warn('bootstrap.story_tags_unreadable', { storyId: row.id })
        return row
      }),
    )
    return true
  } catch (err) {
    // A transient read failure keeps the current store (the write already committed).
    logger.error('bootstrap.stories_hydrate_failed', {
      error: err instanceof Error ? err.message : String(err),
    })
    return false
  }
}

/** A story with no closed chapter on its current branch has no key. */
export async function readStoryChapterNumbers(db: Db): Promise<ReadonlyMap<string, number>> {
  const rows = await db
    .select({ storyId: stories.id, number: sql<number>`max(${chapters.sequenceNumber}) + 1` })
    .from(stories)
    .innerJoin(chapters, eq(chapters.branchId, stories.currentBranchId))
    .groupBy(stories.id)
  return new Map(rows.map((row) => [row.storyId, row.number]))
}

const api = store.getState()
export const storiesStore = {
  useStories,
  getStories,
  setOpenFailure: api.setOpenFailure,
  clearOpenFailure: api.clearOpenFailure,
  __reset: api.__reset,
}

export type { StoriesSnapshot, StoriesState }
