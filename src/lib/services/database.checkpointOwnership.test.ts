import { afterEach, expect, it, vi } from 'vitest'
import { database } from './database.ts'
import { testBranch, testCheckpoint, testStory, testStoryEntry } from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

afterEach(async () => {
  await database.close()
})

it("loads each checkpoint with its entry's branch, and one whose entry is gone", async () => {
  await database.createStory(testStory())
  await database.addStoryEntry(testStoryEntry({ id: 'e1' }))
  await database.addBranch(testBranch({ id: 'b1', forkEntryId: 'e1' }))
  await database.addStoryEntry(testStoryEntry({ id: 'e2', branchId: 'b1' }))
  const anchors = { main: 'e1', branch: 'e2', orphan: 'missing' }
  for (const [index, [id, lastEntryId]] of Object.entries(anchors).entries()) {
    await database.createCheckpoint(testCheckpoint({ id, lastEntryId, createdAt: 3 - index }))
  }

  const loaded = await database.getCheckpoints('s1')

  expect(loaded.map(({ id, branchId, anchored }) => ({ id, branchId, anchored }))).toEqual([
    { id: 'main', branchId: null, anchored: true },
    { id: 'branch', branchId: 'b1', anchored: true },
    { id: 'orphan', branchId: null, anchored: false },
  ])
})
