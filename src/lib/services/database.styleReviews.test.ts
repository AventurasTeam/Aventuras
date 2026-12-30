import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StyleReview } from '#lib/types/index.ts'
import { database } from './database.ts'
import { testStory, testStoryEntry } from './database.testing.ts'

vi.mock('@tauri-apps/plugin-sql', () => import('./database.testing.ts'))
vi.mock('@tauri-apps/api/core', () => import('./database.testing.ts'))

const review: StyleReview = {
  id: 'r1',
  storyId: 's1',
  entryId: 'e1',
  phrases: [{ phrase: 'eyes widening', frequency: 5, issue: '', fix: '', alternatives: [] }],
  overallAssessment: 'Repetitive.',
  reviewedEntryCount: 32,
  failure: null,
  createdAt: 1,
}

describe('style reviews in the database', () => {
  beforeEach(async () => {
    await database.createStory(testStory())
    await database.addStoryEntry(testStoryEntry({ id: 'e1' }))
  })

  afterEach(async () => {
    await database.close()
  })

  it('reads a failed review back as it was saved', async () => {
    const failed: StyleReview = { ...review, phrases: null, failure: '401' }

    await expect(database.insertStyleReview(failed)).resolves.toBe(true)

    expect(await database.getStyleReviews('s1')).toEqual([failed])
  })

  it('refuses a review whose entry is gone instead of throwing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(database.insertStyleReview({ ...review, entryId: 'gone' })).resolves.toBe(false)

    expect(await database.getStyleReviews('s1')).toEqual([])
  })

  it('deletes a review with its entry', async () => {
    await expect(database.insertStyleReview(review)).resolves.toBe(true)

    await database.deleteEntriesWithDependents({ entryIds: ['e1'] })

    expect(await database.getStyleReviews('s1')).toEqual([])
  })
})
