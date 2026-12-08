import { beforeEach, describe, expect, it } from 'vitest'

import { embeddingStatusStore } from './embedding-status'

const countFor = (storyId: string | null): number =>
  embeddingStatusStore.staleTotalFor(embeddingStatusStore.getState(), storyId)

describe('embeddingStatusStore', () => {
  beforeEach(() => embeddingStatusStore.__reset())

  it('starts with no story counted', () => {
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: {} })
  })

  it("setStatus writes one story's count", () => {
    embeddingStatusStore.setStatus('story-1', 12)
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: { 'story-1': 12 } })
  })

  it("keeps a story's count when another story's is written", () => {
    embeddingStatusStore.setStatus('story-1', 12)
    embeddingStatusStore.setStatus('story-2', 3)
    expect(countFor('story-1')).toBe(12)
    expect(countFor('story-2')).toBe(3)
  })

  it('a later count for a story replaces its earlier one', () => {
    embeddingStatusStore.setStatus('story-1', 12)
    embeddingStatusStore.setStatus('story-1', 4)
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: { 'story-1': 4 } })
  })

  it("a zero count drops the story's key", () => {
    embeddingStatusStore.setStatus('story-1', 12)
    embeddingStatusStore.setStatus('story-2', 3)
    embeddingStatusStore.setStatus('story-1', 0)
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: { 'story-2': 3 } })
  })

  it('reads 0 for an uncounted story, for no story and for an inherited key', () => {
    embeddingStatusStore.setStatus('story-1', 12)
    expect(countFor('story-2')).toBe(0)
    expect(countFor(null)).toBe(0)
    expect(countFor('constructor')).toBe(0)
  })

  it("forget drops one story's count and keeps another's", () => {
    embeddingStatusStore.setStatus('story-1', 12)
    embeddingStatusStore.setStatus('story-2', 3)
    embeddingStatusStore.forget('story-1')
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: { 'story-2': 3 } })
  })

  it('forget of an uncounted story leaves the state object as it was', () => {
    embeddingStatusStore.setStatus('story-1', 12)
    const before = embeddingStatusStore.getState()
    embeddingStatusStore.forget('story-2')
    expect(embeddingStatusStore.getState()).toBe(before)
  })

  it('__reset empties the map', () => {
    embeddingStatusStore.setStatus('story-1', 12)
    embeddingStatusStore.__reset()
    expect(embeddingStatusStore.getState()).toEqual({ staleByStory: {} })
  })
})
