import { describe, expect, it } from 'vitest'

import { activationStory } from './activation-story'

const story = (id: string, lastOpenedAt: number | null, status = 'active') => ({
  id,
  title: id,
  status,
  lastOpenedAt,
})

const TOWER = story('tower', 100)
const HARBOR = story('harbor', 200)

// `toBe` throughout: it gives back the row it was handed, never a copy.
describe('activationStory', () => {
  it('takes the open story over one opened later', () => {
    expect(activationStory([TOWER, HARBOR], 'tower')).toBe(TOWER)
  })

  it('takes the most recently opened with none open', () => {
    expect(activationStory([TOWER, HARBOR], null)).toBe(HARBOR)
    expect(activationStory([HARBOR, TOWER], null)).toBe(HARBOR)
  })

  it('skips an archived story for an older active one', () => {
    expect(activationStory([TOWER, story('shelved', 300, 'archived')], null)).toBe(TOWER)
  })

  it('skips a draft for an older active one', () => {
    expect(activationStory([TOWER, story('sketch', 300, 'draft')], null)).toBe(TOWER)
  })

  it('takes an open story that is archived, or was never opened before', () => {
    const shelved = story('shelved', 50, 'archived')
    const fresh = story('fresh', null)
    expect(activationStory([HARBOR, shelved], 'shelved')).toBe(shelved)
    expect(activationStory([HARBOR, fresh], 'fresh')).toBe(fresh)
  })

  it('skips stories never opened', () => {
    expect(activationStory([story('unopened', null), TOWER], null)).toBe(TOWER)
  })

  it('gives none with nothing to offer', () => {
    expect(activationStory([], null)).toBeNull()
    expect(
      activationStory([story('unopened', null), story('shelved', 300, 'archived')], null),
    ).toBeNull()
  })

  // The list is read after the tab shows: naming another story meanwhile would mislead.
  it('gives none for an open story the list does not hold', () => {
    expect(activationStory([TOWER, HARBOR], 'unread')).toBeNull()
  })

  it('takes the first of two opened at the same moment', () => {
    const twin = story('twin', 200)
    expect(activationStory([HARBOR, twin], null)).toBe(HARBOR)
    expect(activationStory([twin, HARBOR], null)).toBe(twin)
  })
})
