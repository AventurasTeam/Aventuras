import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StyleReview } from '#lib/types/index.ts'

const mocks = vi.hoisted(() => {
  const execute = vi.fn(async (..._args: unknown[]) => ({ rowsAffected: 1 }))
  const select = vi.fn(async (..._args: unknown[]): Promise<unknown[]> => [])
  const close = vi.fn(async () => {})
  const load = vi.fn(async () => ({ execute, select, close }))
  return { execute, select, close, load }
})

vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: mocks.load } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => []) }))

import { database } from './database'

const review: StyleReview = {
  id: 'r1',
  storyId: 's1',
  entryId: 'e1',
  phrases: [{ phrase: 'eyes widening', frequency: 5, severity: 'medium', alternatives: [] }],
  overallAssessment: 'Repetitive.',
  reviewedEntryCount: 32,
  failure: null,
  createdAt: 1,
}

describe('style reviews in the database', () => {
  beforeEach(async () => {
    await database.close()
    vi.clearAllMocks()
  })

  afterEach(async () => {
    await database.close()
  })

  it('turns foreign keys on when the connection opens, which the review cascade needs', async () => {
    await database.getStyleReviews('s1')

    expect(mocks.execute.mock.calls[0][0]).toBe('PRAGMA foreign_keys = ON')
  })

  it('drops a review whose entry is gone instead of throwing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.execute.mockImplementation(async (sql: unknown) => {
      if (String(sql).includes('style_reviews')) throw new Error('FOREIGN KEY constraint failed')
      return { rowsAffected: 1 }
    })

    await expect(database.insertStyleReview(review)).resolves.toBe(false)
  })

  it('stores a failed review with no phrases', async () => {
    mocks.execute.mockImplementation(async () => ({ rowsAffected: 1 }))

    await database.insertStyleReview({ ...review, phrases: null, failure: '401' })

    const call = mocks.execute.mock.calls.find(([sql]) => String(sql).includes('style_reviews'))
    expect(call?.[1]).toEqual(['r1', 's1', 'e1', null, 'Repetitive.', 32, '401', 1])
  })

  it('reads a failed row back as a failure', async () => {
    mocks.select.mockImplementation(async (sql: unknown) =>
      String(sql).includes('style_reviews')
        ? [
            {
              id: 'r1',
              story_id: 's1',
              entry_id: 'e1',
              phrases: null,
              overall_assessment: 'Analysis failed.',
              reviewed_entry_count: 32,
              failure: '401',
              created_at: 1,
            },
          ]
        : [],
    )

    const [read] = await database.getStyleReviews('s1')

    expect(read).toMatchObject({ entryId: 'e1', phrases: null, failure: '401' })
  })
})
