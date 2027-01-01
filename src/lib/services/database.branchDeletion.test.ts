import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { database, type TableName } from './database.ts'
import {
  idsIn,
  testBranch,
  testChange,
  testChapter,
  testCheckpoint,
  testLorebookEntry,
  testStory,
  testStoryEntry,
} from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

const TABLES: TableName[] = [
  'story_branches',
  'story_entries',
  'story_chapters',
  'story_checkpoints',
  'story_world_state_changes',
  'story_characters',
  'story_locations',
  'story_items',
  'story_beats',
  'story_lorebook_entries',
]

const everyId = () => TABLES.flatMap((table) => idsIn(table).map((id) => `${table}: ${id}`))

/** One row of everything a branch can own, each with an id that starts with the owner. */
async function seedOwnedRows(owner: string, branchId: string | null) {
  const own = (row: string) => ({ id: `${owner}-${row}`, storyId: 's1', branchId })
  const entryId = `${owner}-entry`
  await database.addStoryEntry(testStoryEntry({ ...own('entry'), position: 1 }))
  await database.addChapter(
    testChapter({ ...own('chapter'), startEntryId: entryId, endEntryId: entryId }),
    { mark: false },
  )
  await database.createCheckpoint(
    testCheckpoint({ id: `${owner}-checkpoint`, lastEntryId: entryId }),
  )
  await database.runStatement(
    database.worldStateRecordStatement(testChange({ ...own('change'), entryId })),
  )
  await database.addCharacter({
    ...own('character'),
    name: 'Mira',
    description: null,
    relationship: null,
    traits: [],
    visualDescriptors: {},
    portrait: null,
    status: 'active',
    metadata: null,
  })
  await database.addLocation({
    ...own('location'),
    name: 'Keep',
    description: null,
    visited: false,
    current: false,
    connections: [],
    metadata: null,
  })
  await database.addItem({
    ...own('item'),
    name: 'Key',
    description: null,
    quantity: 1,
    equipped: false,
    location: 'inventory',
    metadata: null,
  })
  await database.addStoryBeat({
    ...own('beat'),
    title: 'Escape',
    description: null,
    type: 'quest',
    status: 'active',
    triggeredAt: null,
    metadata: null,
  })
  await database.addEntry(testLorebookEntry(own('lore')))
}

describe('deleting a branch', () => {
  beforeEach(async () => {
    await database.createStory(testStory())
    await seedOwnedRows('main', null)
    for (const id of ['gone', 'kept']) {
      await database.addBranch(testBranch({ id, forkEntryId: 'main-entry' }))
      await seedOwnedRows(id, id)
    }
    // On an entry the branch inherits, so it does not go when the branch's own entries do.
    await database.runStatement(
      database.worldStateRecordStatement(
        testChange({ id: 'gone-change-inherited', branchId: 'gone', entryId: 'main-entry' }),
      ),
    )
  })

  afterEach(async () => {
    await database.close()
  })

  it('removes what belongs to it and nothing else', async () => {
    const others = everyId().filter((id) => !id.includes(': gone'))

    await database.deleteBranch('gone')

    expect(everyId()).toEqual(others)
  })

  it('is blocked by its children, and by branches that fork from its entries', async () => {
    const add = (id: string, parentBranchId: string | null, forkEntryId: string) =>
      database.addBranch(testBranch({ id, parentBranchId, forkEntryId }))
    await add('child', 'gone', 'main-entry')
    await add('fork-only', null, 'gone-entry')
    await add('unrelated', 'kept', 'kept-entry')

    const blocking = await database.getBranchesDependingOn('gone')

    expect(blocking.map((branch) => branch.id).sort()).toEqual(['child', 'fork-only'])
    expect(await database.getBranchesDependingOn('unrelated')).toEqual([])
  })

  it('works when the branch forks from its own entry', async () => {
    await database.addBranch(testBranch({ id: 'self', forkEntryId: 'self-entry' }))
    await seedOwnedRows('self', 'self')

    await database.deleteBranch('self')

    expect(everyId().filter((id) => id.includes(': self'))).toEqual([])
  })

  it('leaves everything in place when it fails partway', async () => {
    // Holds on to an entry of the branch, so deleting the entries fails.
    await database.addChapter(
      testChapter({
        id: 'kept-blocker',
        branchId: 'kept',
        startEntryId: 'gone-entry',
        endEntryId: 'kept-entry',
      }),
      { mark: false },
    )
    const before = everyId()

    await expect(database.deleteBranch('gone')).rejects.toThrow('FOREIGN KEY constraint failed')

    expect(everyId()).toEqual(before)
  })
})
