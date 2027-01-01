import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { database } from './database.ts'
import {
  testBranch,
  testChange,
  testChapter,
  testLorebookEntry,
  testStory,
  testStoryEntry,
} from './database.testing.ts'
import type { Entry } from '#lib/types/index.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

const addEntries = async (branchId: string | null, entries: Record<string, number>) => {
  for (const [id, position] of Object.entries(entries)) {
    await database.addStoryEntry(testStoryEntry({ id, position, branchId }))
  }
}

const seenBy = async (branchId: string | null) =>
  (await database.getEntriesSeenByBranch('s1', branchId)).map((entry) => entry.id)

beforeEach(async () => {
  await database.createStory(testStory())
  await addEntries(null, { m0: 0, m1: 1, m2: 2 })
  await database.addBranch(testBranch({ id: 'a', forkEntryId: 'm1' }))
  await addEntries('a', { a2: 2, a3: 3 })
  await database.addBranch(testBranch({ id: 'b', forkEntryId: 'm1' }))
  await addEntries('b', { b2: 2 })
  await database.addBranch(testBranch({ id: 'nested', parentBranchId: 'a', forkEntryId: 'a2' }))
  await addEntries('nested', { n3: 3 })
})

afterEach(async () => {
  await database.close()
})

describe('the entries a branch sees', () => {
  it.each([
    [null, ['m0', 'm1', 'm2']],
    ['a', ['m0', 'm1', 'a2', 'a3']],
    ['b', ['m0', 'm1', 'b2']],
    ['nested', ['m0', 'm1', 'a2', 'n3']],
    ['missing', []],
  ])('on %s are its own and its ancestors’ up to each fork', async (branchId, expected) => {
    expect(await seenBy(branchId)).toEqual(expected)
    const last = await database.getLastEntrySeenByBranch('s1', branchId)
    expect(last?.id).toBe(expected.at(-1))
  })

  it('include all of the parent when the fork entry is missing, ancestors first', async () => {
    await database.addBranch(testBranch({ id: 'lost', parentBranchId: 'a', forkEntryId: 'gone' }))
    await addEntries('lost', { l3: 3 })

    expect(await seenBy('lost')).toEqual(['m0', 'm1', 'a2', 'a3', 'l3'])
    expect((await database.getLastEntrySeenByBranch('s1', 'lost'))?.id).toBe('l3')
  })

  it('leave out other stories', async () => {
    await database.createStory(testStory('s2'))
    await database.addStoryEntry(testStoryEntry({ id: 'other', storyId: 's2' }))

    expect(await seenBy(null)).toEqual(['m0', 'm1', 'm2'])
  })

  it('come back whole', async () => {
    const [first] = await database.getEntriesSeenByBranch('s1', 'nested')
    expect(first).toEqual(await database.getStoryEntry('m0'))
  })

  it('are counted for every branch at once', async () => {
    expect(await database.countEntriesSeenByBranches('s1')).toEqual(
      new Map([
        [null, 3],
        ['a', 4],
        ['b', 3],
        ['nested', 4],
      ]),
    )
  })
})

describe('the chapters a branch sees', () => {
  it('are its own, and its ancestors’ that end by each fork', async () => {
    const chapters = [
      { id: 'main1', number: 1, branchId: null, startEntryId: 'm0', endEntryId: 'm1' },
      { id: 'main2', number: 2, branchId: null, startEntryId: 'm2', endEntryId: 'm2' },
      { id: 'a2', number: 2, branchId: 'a', startEntryId: 'a2', endEntryId: 'a2' },
      { id: 'a3', number: 3, branchId: 'a', startEntryId: 'a3', endEntryId: 'a3' },
    ]
    for (const chapter of chapters) await database.addChapter(testChapter(chapter))

    const seen = async (branchId: string | null) =>
      (await database.getChaptersSeenByBranch('s1', branchId)).map((chapter) => chapter.id)
    expect(await seen(null)).toEqual(['main1', 'main2'])
    expect(await seen('a')).toEqual(['main1', 'a2', 'a3'])
    expect(await seen('b')).toEqual(['main1'])
    expect(await seen('nested')).toEqual(['main1', 'a2'])
  })
})

describe('the history a branch sees', () => {
  it('was written on its line, on entries it sees', async () => {
    const records = [
      { id: 'on-main', entryId: 'm1', branchId: null },
      { id: 'after-the-fork', entryId: 'm2', branchId: null },
      { id: 'on-parent', entryId: 'a2', branchId: 'a' },
      { id: 'sibling-on-shared', entryId: 'm1', branchId: 'b' },
      { id: 'own', entryId: 'n3', branchId: 'nested' },
    ]
    for (const record of records) {
      await database.runStatement(database.worldStateRecordStatement(testChange(record)))
    }

    const seen = async (branchId: string | null, fromPosition?: number) =>
      (await database.getWorldStateRecords('s1', branchId, ['change'], fromPosition)).map(
        (record) => record.id,
      )
    expect(await seen('nested')).toEqual(['on-main', 'on-parent', 'own'])
    expect(await seen('nested', 2)).toEqual(['on-parent', 'own'])
    expect(await seen('b')).toEqual(['on-main', 'sibling-on-shared'])
    expect(await seen(null)).toEqual(['on-main', 'after-the-fork'])
  })

  it('includes its ancestors’ marks', async () => {
    const chapter = { startEntryId: 'm0', endEntryId: 'm1' }
    await database.addChapter(testChapter({ id: 'main', ...chapter }))
    await database.addChapter(testChapter({ id: 'sibling', ...chapter, branchId: 'b' }))

    const marks = await database.getWorldStateMarks('s1', 'nested')
    expect(marks.map((mark) => mark.entityId)).toEqual(['main'])
  })
})

describe('the world state of a COW branch', () => {
  const addLore = (id: string, entry: Partial<Entry>) =>
    database.addEntry(testLorebookEntry({ id, ...entry }))
  const seen = async (branchId: string) =>
    (await database.getWorldStateSeenByBranch('s1', branchId)).lorebookEntries

  it('takes the nearest override, in the place of the row it replaces', async () => {
    await addLore('first', { createdAt: 1 })
    await addLore('second', { createdAt: 2 })
    await addLore('first-on-a', { createdAt: 3, branchId: 'a', overridesId: 'first' })
    await addLore('only-on-a', { createdAt: 4, branchId: 'a' })
    await addLore('first-on-nested', { createdAt: 5, branchId: 'nested', overridesId: 'first' })

    const ids = async (branchId: string) => (await seen(branchId)).map((entry) => entry.id)
    expect(await ids('a')).toEqual(['first-on-a', 'second', 'only-on-a'])
    expect(await ids('b')).toEqual(['first', 'second'])
    expect(await ids('nested')).toEqual(['first-on-nested', 'second', 'only-on-a'])
  })

  it('hides a row only on the branch that deleted it', async () => {
    await addLore('lore', {})
    await addLore('deleted-on-a', { branchId: 'a', overridesId: 'lore', deleted: true })

    expect(await seen('a')).toEqual([])
    expect(await seen('nested')).toMatchObject([{ id: 'deleted-on-a', deleted: false }])
  })
})

describe('deleting an entry a branch forks from', () => {
  it('is refused, along with everything in the same batch', async () => {
    await expect(database.deleteEntriesWithDependents({ entryIds: ['a3', 'a2'] })).rejects.toThrow(
      'a branch forks from',
    )

    expect(await seenBy('a')).toEqual(['m0', 'm1', 'a2', 'a3'])
  })

  it('works once the branch is gone', async () => {
    await database.deleteBranch('nested')
    await database.deleteEntriesWithDependents({ entryIds: ['a2'] })

    expect(await seenBy('a')).toEqual(['m0', 'm1', 'a3'])
  })
})
