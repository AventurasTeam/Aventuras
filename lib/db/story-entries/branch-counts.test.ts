import { beforeEach, describe, expect, it } from 'vitest'

import { createTestDb } from '../__tests__/test-db'
import { branches, chapters, stories, storyEntries } from '../schema'
import type { NewChapter, NewStoryEntry } from '../types'
import { readBranchCounts } from './branch-counts'

type Db = Awaited<ReturnType<typeof createTestDb>>['db']

const entry = (branchId: string, position: number, kind: NewStoryEntry['kind']): NewStoryEntry => ({
  id: `e${position}`,
  branchId,
  position,
  kind,
  content: 'x',
  createdAt: position,
})

const chapter = (branchId: string, sequenceNumber: number): NewChapter => ({
  id: `ch${sequenceNumber}`,
  branchId,
  sequenceNumber,
  title: 'T',
  summary: 'S',
  theme: 'H',
  startEntryId: 'e1',
  endEntryId: 'e2',
  tokenCount: 10,
  closedAt: 1,
  createdAt: 1,
  updatedAt: 1,
})

describe('readBranchCounts', () => {
  let db: Db

  beforeEach(async () => {
    ;({ db } = await createTestDb())
    await db.insert(stories).values({ id: 's1', title: 'S', createdAt: 0, updatedAt: 0 })
    await db.insert(branches).values([
      { id: 'br_main', storyId: 's1', name: 'main', createdAt: 0 },
      { id: 'br_fork', storyId: 's1', name: 'fork', createdAt: 0 },
      { id: 'br_empty', storyId: 's1', name: 'empty', createdAt: 0 },
    ])
    // A branch copy keeps its ids, so the fork's rows share `e1` and `ch1` with main's.
    await db
      .insert(storyEntries)
      .values([
        entry('br_main', 1, 'opening'),
        entry('br_main', 2, 'user_action'),
        entry('br_main', 3, 'ai_reply'),
        entry('br_main', 4, 'system'),
        entry('br_fork', 1, 'opening'),
      ])
    await db
      .insert(chapters)
      .values([chapter('br_main', 1), chapter('br_main', 2), chapter('br_fork', 1)])
  })

  it('counts every entry but system ones, the opening included, and the chapter rows', async () => {
    expect(await readBranchCounts('br_main', db)).toEqual({ entries: 3, chapters: 2 })
  })

  it("leaves a sibling branch's rows out", async () => {
    expect(await readBranchCounts('br_fork', db)).toEqual({ entries: 1, chapters: 1 })
  })

  it.each(['br_empty', 'br_unknown'])('is zeros for %s', async (branchId) => {
    expect(await readBranchCounts(branchId, db)).toEqual({ entries: 0, chapters: 0 })
  })
})
