import { describe, expect, it } from 'vitest'

import { chapterIdsOf, DIFF_TABLES } from '@/lib/history'

describe('the lib/history barrel', () => {
  it("lists the twelve delta-logged tables, World and Plot History's seven first", () => {
    expect(DIFF_TABLES).toEqual([
      'entities',
      'lore',
      'threads',
      'happenings',
      'character_relationships',
      'happening_involvements',
      'happening_awareness',
      'story_entries',
      'chapters',
      'translations',
      'branch_era_flips',
      'entry_assets',
    ])
  })

  it("gives a story entry's chapter ids", () => {
    expect(
      chapterIdsOf('story_entries', { old: { chapterId: null }, new: { chapterId: 'chap_3' } }),
    ).toEqual(['chap_3'])
  })
})
