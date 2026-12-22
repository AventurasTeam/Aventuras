import { beforeEach, describe, expect, it } from 'vitest'

import { embedderSwapStore, openEmbedderSwapDialog } from './embedder-swap'

describe('embedderSwapStore', () => {
  beforeEach(() => embedderSwapStore.__reset())

  it('openEmbedderSwapDialog stores the story id and opens the dialog', () => {
    openEmbedderSwapDialog('story-1')
    expect(embedderSwapStore.getState().dialog).toStrictEqual({ storyId: 'story-1' })
  })

  it('closeDialog clears dialog state but not progress', () => {
    openEmbedderSwapDialog('story-1')
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.setProgress({ storyId: 'story-1', done: 3, total: 10 })
    embedderSwapStore.closeDialog()
    expect(embedderSwapStore.getState().dialog).toBeNull()
    expect(embedderSwapStore.getState().progress['story-1']).toEqual({
      storyId: 'story-1',
      kind: 'reindex',
      done: 3,
      total: 10,
      cancelRequested: false,
    })
  })

  it('opens a relabel with no counts, and per-batch counts leave it so', () => {
    embedderSwapStore.beginProgress('story-1', 'relabel')
    embedderSwapStore.setProgress({ storyId: 'story-1', done: 1, total: 4 })
    expect(embedderSwapStore.getState().progress['story-1']).toEqual({
      storyId: 'story-1',
      kind: 'relabel',
      cancelRequested: false,
    })
  })

  it('opens no entry for a count with no run in flight', () => {
    embedderSwapStore.setProgress({ storyId: 'story-1', done: 1, total: 4 })
    expect(embedderSwapStore.getState().progress['story-1']).toBeUndefined()
  })

  it('requestCancel flips the cancel flag the engine polls', () => {
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.requestCancel('story-1')
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(true)
    embedderSwapStore.clearProgress('story-1')
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(false)
    expect(embedderSwapStore.getState().progress['story-1']).toBeUndefined()
  })

  it('per-batch setProgress keeps a cancel already requested against the run', () => {
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.requestCancel('story-1')
    embedderSwapStore.setProgress({ storyId: 'story-1', done: 16, total: 64 })
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(true)
  })

  it('beginProgress opens a run that is necessarily un-cancelled', () => {
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.requestCancel('story-1')
    embedderSwapStore.beginProgress('story-1', 'reindex')
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(false)
  })

  it('a second story staging concurrently cannot disturb the first run', () => {
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.requestCancel('story-1')

    // The swap lock is per-story, so story-2 may legitimately start while
    // story-1 is mid-stage. It must not inherit or clear story-1's cancel.
    embedderSwapStore.beginProgress('story-2', 'reindex')
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(true)
    expect(embedderSwapStore.isCancelRequested('story-2')).toBe(false)

    // Nor may story-1's per-batch reporting overwrite story-2's counts.
    embedderSwapStore.setProgress({ storyId: 'story-1', done: 8, total: 64 })
    embedderSwapStore.setProgress({ storyId: 'story-2', done: 1, total: 2 })
    expect(embedderSwapStore.getState().progress['story-1']).toMatchObject({ done: 8 })
    expect(embedderSwapStore.getState().progress['story-2']).toMatchObject({ done: 1 })

    // And finishing one leaves the other's run untouched.
    embedderSwapStore.clearProgress('story-2')
    expect(embedderSwapStore.getState().progress['story-2']).toBeUndefined()
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(true)
  })

  it('deferResume records one story and is replaced, not accumulated', () => {
    embedderSwapStore.deferResume('story-1')
    expect(embedderSwapStore.getState().resumeDeferredFor).toBe('story-1')
    // Single slot: deferring another story releases the first, so returning to it
    // prompts again rather than inheriting a suppression it never asked for.
    embedderSwapStore.deferResume('story-2')
    expect(embedderSwapStore.getState().resumeDeferredFor).toBe('story-2')
    embedderSwapStore.clearDeferredResume()
    expect(embedderSwapStore.getState().resumeDeferredFor).toBeNull()
  })

  it('deferring does not touch the swap marker or progress', () => {
    embedderSwapStore.beginProgress('story-1', 'reindex')
    embedderSwapStore.deferResume('story-1')
    // Later hides the prompt, never the condition behind it.
    expect(embedderSwapStore.getState().progress['story-1']?.storyId).toBe('story-1')
  })

  it('expires a resume deferral when another story becomes current', () => {
    embedderSwapStore.deferResume('story-1')

    embedderSwapStore.expireDeferredResume('story-2', 'model-b')

    expect(embedderSwapStore.getState().resumeDeferredFor).toBeNull()
  })

  it('expires a resume deferral when its swap marker clears', () => {
    embedderSwapStore.deferResume('story-1')

    embedderSwapStore.expireDeferredResume('story-1', null)

    expect(embedderSwapStore.getState().resumeDeferredFor).toBeNull()
  })

  it('keeps a resume deferral while its story and marker still match', () => {
    embedderSwapStore.deferResume('story-1')

    embedderSwapStore.expireDeferredResume('story-1', 'model-a')

    expect(embedderSwapStore.getState().resumeDeferredFor).toBe('story-1')
  })

  it('requestCancel with no run in flight cannot leave a flag behind', () => {
    embedderSwapStore.requestCancel('story-1')
    expect(embedderSwapStore.getState().progress['story-1']).toBeUndefined()
    openEmbedderSwapDialog('story-2')
    // Nesting the flag under the run entry is what makes this structural: there
    // is no slot for a cancel to sit in while nothing is running.
    expect(embedderSwapStore.isCancelRequested('story-1')).toBe(false)
    expect(embedderSwapStore.getState().dialog).toEqual({ storyId: 'story-2' })
  })

  it('openEmbedderSwapDialog carries a preselected model id when given one', () => {
    openEmbedderSwapDialog('story-1', 'onnx-community/embeddinggemma-300m-ONNX')
    expect(embedderSwapStore.getState().dialog).toEqual({
      storyId: 'story-1',
      preselectModelId: 'onnx-community/embeddinggemma-300m-ONNX',
    })
  })

  it('upgrade deferrals hold per story for the session, each cleared only for itself', () => {
    embedderSwapStore.deferUpgrade('story-1')
    embedderSwapStore.deferUpgrade('story-2')
    // Unlike the resume slot, deferring B must not re-arm A: Later holds until next launch.
    expect(embedderSwapStore.getState().upgradeDeferred).toEqual(new Set(['story-1', 'story-2']))
    embedderSwapStore.clearDeferredUpgradeFor('story-2')
    expect(embedderSwapStore.getState().upgradeDeferred).toEqual(new Set(['story-1']))
  })

  it('re-deferring or clearing an absent id leaves the state untouched', () => {
    embedderSwapStore.deferUpgrade('story-1')
    const before = embedderSwapStore.getState()
    embedderSwapStore.deferUpgrade('story-1')
    embedderSwapStore.clearDeferredUpgradeFor('story-2')
    expect(embedderSwapStore.getState()).toBe(before)
  })

  it('records the last error per story and clears only the story named', () => {
    embedderSwapStore.setLastError('story-1', 'provider down')
    embedderSwapStore.setLastError('story-2', 'ORT init failed')
    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(
      new Map([
        ['story-1', 'provider down'],
        ['story-2', 'ORT init failed'],
      ]),
    )

    embedderSwapStore.clearLastError('story-1')

    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(
      new Map([['story-2', 'ORT init failed']]),
    )
  })

  it('a newer error replaces the older one for its story', () => {
    embedderSwapStore.setLastError('story-1', 'provider down')
    embedderSwapStore.setLastError('story-1', 'auth failed')
    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(
      new Map([['story-1', 'auth failed']]),
    )
  })

  it('clearing a story with no error leaves the state untouched', () => {
    embedderSwapStore.setLastError('story-1', 'provider down')
    const before = embedderSwapStore.getState()
    embedderSwapStore.clearLastError('story-2')
    expect(embedderSwapStore.getState()).toBe(before)
  })

  it('__reset drops every last error', () => {
    embedderSwapStore.setLastError('story-1', 'provider down')
    embedderSwapStore.__reset()
    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(new Map())
  })
})
