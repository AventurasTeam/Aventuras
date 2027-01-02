import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorldStateRecord } from '#lib/types/index.ts'
import { database } from './database.ts'
import {
  idsIn,
  testBranch,
  testChange,
  testChapter,
  testCheckpoint,
  testStory,
  testStoryEntry,
} from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

const addRecord = (record: WorldStateRecord) =>
  database.runStatement(database.worldStateRecordStatement(record))

beforeEach(async () => {
  await database.createStory(testStory())
  await database.addStoryEntry(testStoryEntry({ id: 'e1', position: 0 }))
  await database.addStoryEntry(testStoryEntry({ id: 'e2', position: 1 }))
})

afterEach(async () => {
  await database.close()
})

describe('deleting an entry without a rollback', () => {
  beforeEach(async () => {
    const base = { storyId: 's1', branchId: null, entryId: 'e2', seq: 0, createdAt: 1 }
    await addRecord(testChange({ id: 'change', entryId: 'e2' }))
    await addRecord({ ...base, id: 'break', kind: 'break' })
    await addRecord({ ...base, id: 'gap', kind: 'header', continuous: false, coverage: 'full' })
    await addRecord({ ...base, id: 'header', kind: 'header', continuous: true, coverage: 'full' })
  })

  it('moves its changes and breaks to the entry before', async () => {
    await database.deleteEntriesWithDependents({ entryIds: ['e2'], recordsTo: 'e1' })

    const records = await database.getWorldStateRecordsForStory('s1')
    expect(records.map(({ id, entryId }) => ({ id, entryId }))).toEqual([
      { id: 'change', entryId: 'e1' },
      { id: 'break', entryId: 'e1' },
      { id: 'gap', entryId: 'e1' },
    ])
    expect(idsIn('story_entries')).toEqual(['e1'])
  })

  it('deletes them with it when there is no entry before', async () => {
    await database.deleteEntriesWithDependents({ entryIds: ['e2'] })

    expect(idsIn('story_world_state_changes')).toEqual([])
    expect(idsIn('story_entries')).toEqual(['e1'])
  })
})

describe('clearing a story for an imported chat', () => {
  it("drops the main branch's entries with their chapters, checkpoints and records", async () => {
    // A fork on e1 or e2 would block the delete.
    await database.addBranch(testBranch({ id: 'b1', forkEntryId: 'missing' }))
    await database.addStoryEntry(testStoryEntry({ id: 'b1-entry', branchId: 'b1' }))
    await addRecord(testChange({ id: 'b1-change', entryId: 'b1-entry', branchId: 'b1' }))
    await addRecord(testChange({ id: 'change', entryId: 'e2' }))
    await database.addChapter(testChapter({ id: 'ch1', startEntryId: 'e1', endEntryId: 'e2' }))
    await database.createCheckpoint(testCheckpoint({ id: 'cp1', lastEntryId: 'e2' }))

    await database.clearStoryEntries('s1', ['cp1'])

    expect(idsIn('story_entries')).toEqual(['b1-entry'])
    expect(idsIn('story_world_state_changes')).toEqual(['b1-change'])
    expect(idsIn('story_chapters')).toEqual([])
    expect(idsIn('story_checkpoints')).toEqual([])
  })
})
