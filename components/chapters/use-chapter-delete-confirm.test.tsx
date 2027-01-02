// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DeltaReplayError,
  type ChapterDeleteMode,
  type ChapterDeletePreview,
  type ChapterDeleteRefusal,
  type RemoveChapterResult,
} from '@/lib/actions'
import { logger } from '@/lib/diagnostics'
import { chapterOverlaysStore, generationStore } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { chapterDeleteRefusalCopy, useChapterDeleteConfirm } from './use-chapter-delete-confirm'

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

type LoadPreview = (chapterId: string) => Promise<ChapterDeletePreview | ChapterDeleteRefusal>
type Remove = (chapterId: string, mode: ChapterDeleteMode) => Promise<RemoveChapterResult>
type Hook = ReturnType<typeof useChapterDeleteConfirm>

const NOT_LATEST = 'This is no longer the latest chapter.'
const FAILED = "Couldn't delete the chapter."
const BLOCKED = 'Unavailable while generating.'
const RESYNC_FAILED =
  "The chapter was deleted, but the Timeline couldn't refresh. Reopen the story."

const PREVIEW: ChapterDeletePreview = {
  chapterNumber: 2,
  createdLore: { count: 1, userEdited: false },
  otherChanges: 3,
  turnsSince: 4,
  after: 'waits',
}
const RECOUNTED: ChapterDeletePreview = { ...PREVIEW, otherChanges: 5 }
const STALE: ChapterDeletePreview = { ...PREVIEW, otherChanges: 4 }
const NEWER: ChapterDeletePreview = { ...PREVIEW, chapterNumber: 3, turnsSince: 0 }

function refusal(code: ChapterDeleteRefusal['code']): ChapterDeleteRefusal {
  return { status: 'rejected', code, reason: `refused: ${code}` }
}

function storeSyncFailed(): DeltaReplayError {
  return new DeltaReplayError('store sync failed', {
    cause: new Error('stale store'),
    actionId: 'act_delete',
    stage: 'store-sync',
  })
}

// A falling reversal flag is one of the points settleCount bumps at; it needs no run fixture.
function settleARun() {
  act(() => {
    generationStore.setReversalInProgress(true)
    generationStore.setReversalInProgress(false)
  })
}

function setup() {
  const loadPreview = vi.fn<LoadPreview>(async () => PREVIEW)
  const remove = vi.fn<Remove>(async () => ({ status: 'ok' }))
  const resync = vi.fn(async (): Promise<unknown> => undefined)
  const { result, rerender, unmount } = renderHook(
    ({ active }: { active: boolean }) =>
      useChapterDeleteConfirm({ branchId: 'br_1', active, loadPreview, remove, resync }),
    { initialProps: { active: true } },
  )
  return { result, rerender, unmount, loadPreview, remove, resync }
}

async function openOn(result: { current: Hook }, chapterId = 'chap_2') {
  await act(async () => {
    await result.current.open(chapterId)
  })
}

beforeEach(() => {
  generationStore.__reset()
  chapterOverlaysStore.__reset()
  vi.mocked(toast.error).mockClear()
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
  vi.spyOn(logger, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useChapterDeleteConfirm: opening and staying true', () => {
  it('opens on the preview, counted at the settle read before its load', async () => {
    const { result, loadPreview } = setup()
    settleARun()
    const settle = generationStore.getSettleCount()

    await openOn(result)

    expect(loadPreview).toHaveBeenCalledWith('chap_2')
    expect(result.current.target).toEqual({
      chapterId: 'chap_2',
      preview: PREVIEW,
      countedAtSettle: settle,
    })
    expect(result.current.pending).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('re-reads the preview when a run settles under the open confirm', async () => {
    const { result, loadPreview } = setup()
    await openOn(result)
    loadPreview.mockResolvedValueOnce(RECOUNTED)

    settleARun()

    await waitFor(() => expect(result.current.target?.preview).toEqual(RECOUNTED))
    expect(loadPreview).toHaveBeenCalledTimes(2)
    expect(loadPreview).toHaveBeenLastCalledWith('chap_2')
  })

  it('drops a re-read a newer settle superseded', async () => {
    const { result, loadPreview } = setup()
    await openOn(result)
    const first = Promise.withResolvers<ChapterDeletePreview>()
    const second = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    settleARun()
    settleARun()
    expect(loadPreview).toHaveBeenCalledTimes(3)

    await act(async () => {
      second.resolve(RECOUNTED)
    })
    await act(async () => {
      first.resolve(STALE)
    })

    expect(result.current.target?.preview).toEqual(RECOUNTED)
  })

  it('shows the newer of two opens resolving out of order, at its settle', async () => {
    const { result, loadPreview } = setup()
    const first = Promise.withResolvers<ChapterDeletePreview>()
    const second = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    let firstOpen!: Promise<void>
    let secondOpen!: Promise<void>
    act(() => {
      firstOpen = result.current.open('chap_2')
    })
    settleARun()
    const newerSettle = generationStore.getSettleCount()
    act(() => {
      secondOpen = result.current.open('chap_3')
    })

    await act(async () => {
      second.resolve(NEWER)
      await secondOpen
    })
    await act(async () => {
      first.resolve(PREVIEW)
      await firstOpen
    })

    expect(result.current.target).toEqual({
      chapterId: 'chap_3',
      preview: NEWER,
      countedAtSettle: newerSettle,
    })
    expect(loadPreview).toHaveBeenCalledTimes(2)
  })

  it('stays closed when dismissed during its opening read', async () => {
    const { result, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    act(() => result.current.dismiss())
    await act(async () => {
      opening.resolve(PREVIEW)
      await pendingOpen
    })

    expect(result.current.target).toBeNull()
  })

  it('raises no toast for an opening read a dismiss superseded', async () => {
    const { result, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeleteRefusal>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    act(() => result.current.dismiss())
    await act(async () => {
      opening.resolve(refusal('not-latest'))
      await pendingOpen
    })

    expect(toast.error).not.toHaveBeenCalled()
  })

  it('closes when the screen loses focus, and stays closed when it returns', async () => {
    const { result, rerender } = setup()
    await openOn(result)

    rerender({ active: false })
    expect(result.current.target).toBeNull()
    rerender({ active: true })

    expect(result.current.target).toBeNull()
  })

  // The route opens it through its save guard, whose Save resolves after the press.
  it('opens nothing once the screen has lost focus, and nothing when it returns', async () => {
    const { result, rerender } = setup()
    rerender({ active: false })

    await openOn(result)
    expect(result.current.target).toBeNull()

    rerender({ active: true })
    expect(result.current.target).toBeNull()
  })

  it('opens nothing for an opening read that resolves after the screen lost focus', async () => {
    const { result, rerender, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    rerender({ active: false })
    await act(async () => {
      opening.resolve(PREVIEW)
      await pendingOpen
    })

    expect(result.current.target).toBeNull()
  })

  it('opens nothing for an opening read that resolves after the review window opened', async () => {
    const { result, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    act(() => chapterOverlaysStore.openReviewWindow({ branchId: 'br_1', chapterId: 'chap_2' }))
    await act(async () => {
      opening.resolve(PREVIEW)
      await pendingOpen
    })

    expect(result.current.target).toBeNull()
    // No chapter row in this test, so the window holds no report.
    expect(chapterOverlaysStore.getState().review).toEqual({
      branchId: 'br_1',
      chapterId: 'chap_2',
      actionId: null,
    })
  })

  it('closes when the review window opens over it, and stays closed after the window goes', async () => {
    const { result } = setup()
    await openOn(result)

    act(() => chapterOverlaysStore.openReviewWindow({ branchId: 'br_1', chapterId: 'chap_2' }))
    expect(result.current.target).toBeNull()
    act(() => chapterOverlaysStore.closeReviewWindow())

    expect(result.current.target).toBeNull()
  })

  it('raises no toast for an opening read refused after the screen lost focus', async () => {
    const { result, rerender, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeleteRefusal>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    rerender({ active: false })
    await act(async () => {
      opening.resolve(refusal('not-latest'))
      await pendingOpen
    })

    expect(toast.error).not.toHaveBeenCalled()
  })

  it('raises no toast for an opening read that fails after the screen unmounted', async () => {
    const { result, unmount, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    unmount()
    await act(async () => {
      opening.reject(new Error('read failed'))
      await pendingOpen
    })

    expect(toast.error).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('opens nothing and toasts when the opening read is refused', async () => {
    const { result, loadPreview } = setup()
    loadPreview.mockResolvedValueOnce(refusal('no-close'))

    await openOn(result)

    expect(result.current.target).toBeNull()
    expect(toast.error).toHaveBeenCalledWith(FAILED)
  })

  it('logs a refused read that means a broken log or a stale card, not the latest-chapter race', async () => {
    const { result, loadPreview } = setup()
    loadPreview
      .mockResolvedValueOnce(refusal('no-close'))
      .mockResolvedValueOnce(refusal('not-found'))
      .mockResolvedValueOnce(refusal('not-latest'))

    for (let i = 0; i < 3; i += 1) await openOn(result)

    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      [
        'app.chapter_delete_preview_refused',
        { branchId: expect.any(String), chapterId: 'chap_2', code: 'no-close' },
      ],
      [
        'app.chapter_delete_preview_refused',
        { branchId: expect.any(String), chapterId: 'chap_2', code: 'not-found' },
      ],
    ])
  })

  it('logs a re-read refused for a missing close', async () => {
    const { result, loadPreview } = setup()
    await openOn(result)
    loadPreview.mockResolvedValueOnce(refusal('no-close'))

    settleARun()

    await waitFor(() => expect(result.current.target).toBeNull())
    expect(logger.warn).toHaveBeenCalledWith(
      'app.chapter_delete_preview_refused',
      expect.objectContaining({ code: 'no-close' }),
    )
  })

  it('names a chapter that is no longer the latest when the opening read is refused', async () => {
    const { result, loadPreview } = setup()
    loadPreview.mockResolvedValueOnce(refusal('not-latest'))

    await openOn(result)

    expect(result.current.target).toBeNull()
    expect(toast.error).toHaveBeenCalledWith(NOT_LATEST)
  })

  it('re-reads when a run settles during the opening read', async () => {
    const { result, loadPreview } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise).mockResolvedValueOnce(RECOUNTED)
    let pendingOpen!: Promise<void>
    act(() => {
      pendingOpen = result.current.open('chap_2')
    })

    settleARun()
    await act(async () => {
      opening.resolve(PREVIEW)
      await pendingOpen
    })

    await waitFor(() => expect(result.current.target?.preview).toEqual(RECOUNTED))
    expect(loadPreview).toHaveBeenCalledTimes(2)
  })

  it('opens nothing, logs and toasts when the opening read throws', async () => {
    const { result, loadPreview } = setup()
    loadPreview.mockRejectedValueOnce(new Error('database is locked'))

    await openOn(result)

    expect(result.current.target).toBeNull()
    expect(toast.error).toHaveBeenCalledWith(FAILED)
    expect(logger.error).toHaveBeenCalledWith(
      'app.chapter_delete_preview_threw',
      expect.objectContaining({ chapterId: 'chap_2', error: 'database is locked' }),
    )
  })

  it('closes the confirm with its toast when a re-read is refused', async () => {
    const { result, loadPreview } = setup()
    await openOn(result)
    loadPreview.mockResolvedValueOnce(refusal('not-latest'))

    settleARun()

    await waitFor(() => expect(result.current.target).toBeNull())
    expect(toast.error).toHaveBeenCalledWith(NOT_LATEST)
  })

  it('keeps the shown preview and logs when a re-read throws', async () => {
    const { result, loadPreview } = setup()
    await openOn(result)
    loadPreview.mockRejectedValueOnce(new Error('database is locked'))

    settleARun()

    await waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith(
        'app.chapter_delete_recount_failed',
        expect.objectContaining({ chapterId: 'chap_2', error: 'database is locked' }),
      ),
    )
    expect(result.current.target?.preview).toEqual(PREVIEW)
    expect(toast.error).not.toHaveBeenCalled()
  })
})

// The route builds these anew each render, over that render's open story: a kept one reads an old one.
describe('useChapterDeleteConfirm: the latest render', () => {
  it('reads, removes and resyncs through the callbacks of the latest render', async () => {
    const calls: string[] = []
    const { result, rerender } = renderHook(
      ({ render }: { render: string }) =>
        useChapterDeleteConfirm({
          branchId: 'br_1',
          active: true,
          loadPreview: async () => {
            calls.push(`load ${render}`)
            return PREVIEW
          },
          remove: async () => {
            calls.push(`remove ${render}`)
            throw storeSyncFailed()
          },
          resync: async () => {
            calls.push(`resync ${render}`)
          },
        }),
      { initialProps: { render: 'first' } },
    )

    rerender({ render: 'second' })
    await openOn(result)
    rerender({ render: 'third' })
    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(calls).toEqual(['load second', 'remove third', 'resync third'])
  })
})

describe('useChapterDeleteConfirm: the removal', () => {
  it('calls remove once for a double confirm, and toasts nothing on ok', async () => {
    const { result, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let first!: Promise<void>
    let second!: Promise<void>

    act(() => {
      first = result.current.confirm('whole')
      second = result.current.confirm('divider-only')
    })

    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('chap_2', 'whole')
    expect(result.current.pending).toBe(true)
    await act(async () => {
      removal.resolve({ status: 'ok' })
      await Promise.all([first, second])
    })
    expect(result.current.target).toBeNull()
    expect(result.current.pending).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('re-reads nothing when a run settles under a running removal', async () => {
    const { result, loadPreview, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    settleARun()
    await act(async () => {
      removal.resolve({ status: 'ok' })
      await confirming
    })

    expect(loadPreview).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('drops a re-read that resolves while a removal runs', async () => {
    const { result, loadPreview, remove } = setup()
    await openOn(result)
    const reread = Promise.withResolvers<ChapterDeleteRefusal>()
    loadPreview.mockReturnValueOnce(reread.promise)
    settleARun()
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    await act(async () => {
      reread.resolve(refusal('not-found'))
    })
    expect(result.current.target?.chapterId).toBe('chap_2')
    expect(toast.error).not.toHaveBeenCalled()

    await act(async () => {
      removal.resolve({ status: 'ok' })
      await confirming
    })
    expect(result.current.target).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('ignores a dismiss while a removal runs', async () => {
    const { result, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('divider-only')
    })

    act(() => result.current.dismiss())
    expect(result.current.target?.chapterId).toBe('chap_2')

    await act(async () => {
      removal.resolve({ status: 'ok' })
      await confirming
    })
    expect(result.current.target).toBeNull()
  })

  it('closes and toasts a refused removal', async () => {
    const { result, remove } = setup()
    await openOn(result)
    remove.mockResolvedValueOnce(refusal('not-latest'))

    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(result.current.target).toBeNull()
    expect(result.current.pending).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(NOT_LATEST)
  })

  // A run started since the last enabled render: the gate now holds the confirm's actions.
  it('keeps the confirm open and says why on an in-flight refusal', async () => {
    const { result, remove } = setup()
    await openOn(result)
    remove.mockResolvedValueOnce(refusal('in-flight'))

    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(result.current.target).toEqual(expect.objectContaining({ preview: PREVIEW }))
    expect(result.current.pending).toBe(false)
    expect(toast.error).toHaveBeenCalledWith(BLOCKED)
  })

  it('closes on an in-flight refusal once a removal the screen lost focus under ends', async () => {
    const { result, rerender, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    rerender({ active: false })
    await act(async () => {
      removal.resolve(refusal('in-flight'))
      await confirming
    })

    expect(result.current.target).toBeNull()
  })

  it('closes on an in-flight refusal once a removal the review window opened over ends', async () => {
    const { result, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    act(() => chapterOverlaysStore.openReviewWindow({ branchId: 'br_1', chapterId: 'chap_2' }))
    await act(async () => {
      removal.resolve(refusal('in-flight'))
      await confirming
    })

    expect(result.current.target).toBeNull()
  })

  it('stays open on an in-flight refusal when focus came back before the removal ended', async () => {
    const { result, rerender, remove } = setup()
    await openOn(result)
    const removal = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removal.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    rerender({ active: false })
    rerender({ active: true })
    await act(async () => {
      removal.resolve(refusal('in-flight'))
      await confirming
    })

    expect(result.current.target).toEqual(expect.objectContaining({ preview: PREVIEW }))
  })

  it('dismisses and confirms again after a refused removal', async () => {
    const { result, remove } = setup()
    await openOn(result)
    remove.mockResolvedValueOnce(refusal('not-latest'))
    await act(async () => {
      await result.current.confirm('whole')
    })

    await openOn(result, 'chap_3')
    act(() => result.current.dismiss())
    expect(result.current.target).toBeNull()
    await openOn(result, 'chap_3')
    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('closes with no toast and resyncs once when the delete committed but its store sync failed', async () => {
    const { result, remove, resync } = setup()
    await openOn(result)
    remove.mockRejectedValueOnce(storeSyncFailed())

    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(result.current.target).toBeNull()
    expect(resync).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith(
      'app.chapter_delete_sync_failed',
      expect.objectContaining({
        chapterId: 'chap_2',
        error: expect.stringContaining('stale store'),
      }),
    )
  })

  it('still resyncs a committed delete whose store sync fails after the screen unmounted', async () => {
    const { result, unmount, remove, resync } = setup()
    await openOn(result)
    const removing = Promise.withResolvers<RemoveChapterResult>()
    remove.mockReturnValueOnce(removing.promise)
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })

    unmount()
    await act(async () => {
      removing.reject(storeSyncFailed())
      await confirming
    })

    expect(resync).toHaveBeenCalledTimes(1)
  })

  it('logs a resync that fails after a committed delete, and toasts that the delete landed', async () => {
    const { result, remove, resync } = setup()
    await openOn(result)
    remove.mockRejectedValueOnce(storeSyncFailed())
    resync.mockRejectedValueOnce(new Error('read failed'))

    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(logger.error).toHaveBeenCalledWith(
      'app.chapter_delete_resync_failed',
      expect.objectContaining({ chapterId: 'chap_2', error: 'read failed' }),
    )
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(RESYNC_FAILED)
    expect(result.current.pending).toBe(false)
  })

  it("ignores a Delete… press while a committed delete's resync runs", async () => {
    const { result, loadPreview, remove, resync } = setup()
    await openOn(result)
    remove.mockRejectedValueOnce(storeSyncFailed())
    const resyncing = Promise.withResolvers<unknown>()
    resync.mockReturnValueOnce(resyncing.promise)
    // The chapter is gone, so a read of it now refuses.
    loadPreview.mockResolvedValue(refusal('not-found'))
    let confirming!: Promise<void>
    act(() => {
      confirming = result.current.confirm('whole')
    })
    await waitFor(() => expect(resync).toHaveBeenCalledTimes(1))

    await act(async () => {
      await result.current.open('chap_2')
    })

    expect(loadPreview).toHaveBeenCalledTimes(1)
    expect(result.current.target).toBeNull()
    expect(toast.error).not.toHaveBeenCalled()
    await act(async () => {
      resyncing.resolve(undefined)
      await confirming
    })
    expect(result.current.pending).toBe(false)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('closes, logs and toasts a removal that threw before it committed', async () => {
    const { result, remove, resync } = setup()
    await openOn(result)
    remove.mockRejectedValueOnce(
      new DeltaReplayError('reverse-replay failed', {
        cause: new Error('database is locked'),
        actionId: 'act_delete',
        stage: 'transaction',
      }),
    )

    await act(async () => {
      await result.current.confirm('divider-only')
    })

    expect(result.current.target).toBeNull()
    expect(resync).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith(FAILED)
    expect(logger.error).toHaveBeenCalledWith(
      'app.chapter_delete_threw',
      expect.objectContaining({
        chapterId: 'chap_2',
        mode: 'divider-only',
        error: expect.stringContaining('database is locked'),
      }),
    )
  })

  it('logs the message of a removal that threw something other than a replay failure', async () => {
    const { result, remove } = setup()
    await openOn(result)
    remove.mockRejectedValueOnce(new Error('bracket failed'))

    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(toast.error).toHaveBeenCalledWith(FAILED)
    expect(logger.error).toHaveBeenCalledWith(
      'app.chapter_delete_threw',
      expect.objectContaining({ chapterId: 'chap_2', error: 'bracket failed' }),
    )
  })
})

// The overlays store holds the confirm's press: one it kept past the confirm would stand for none.
describe('useChapterDeleteConfirm: what the overlays store holds', () => {
  const held = () => chapterOverlaysStore.getState().cardConfirm

  it('holds the press from before its read, through an in-flight refusal', async () => {
    const { result, loadPreview, remove } = setup()
    const opening = Promise.withResolvers<ChapterDeletePreview>()
    loadPreview.mockReturnValueOnce(opening.promise)
    remove.mockResolvedValueOnce(refusal('in-flight'))
    act(() => void result.current.open('chap_2'))
    const press = held()
    expect(press).not.toBeNull()

    await act(async () => {
      opening.resolve(PREVIEW)
    })
    await act(async () => {
      await result.current.confirm('whole')
    })

    expect(held()).toBe(press)
  })

  type Setup = ReturnType<typeof setup>
  const confirmAfter = async ({ result }: Setup) => {
    await openOn(result)
    await act(async () => {
      await result.current.confirm('whole')
    })
  }
  const ENDS: [name: string, run: (s: Setup) => Promise<void>][] = [
    [
      'a refused opening read',
      async (s) => {
        s.loadPreview.mockResolvedValueOnce(refusal('not-latest'))
        await openOn(s.result)
      },
    ],
    [
      'an opening read that throws',
      async (s) => {
        s.loadPreview.mockRejectedValueOnce(new Error('database is locked'))
        await openOn(s.result)
      },
    ],
    [
      'a dismiss',
      async (s) => {
        await openOn(s.result)
        act(() => s.result.current.dismiss())
      },
    ],
    ['a removal', confirmAfter],
    [
      'a refused removal',
      async (s) => {
        s.remove.mockResolvedValueOnce(refusal('not-latest'))
        await confirmAfter(s)
      },
    ],
    [
      'a removal that throws',
      async (s) => {
        s.remove.mockRejectedValueOnce(new Error('bracket failed'))
        await confirmAfter(s)
      },
    ],
    [
      'an unmount during the opening read',
      async (s) => {
        s.loadPreview.mockReturnValueOnce(new Promise(() => {}))
        act(() => void s.result.current.open('chap_2'))
        s.unmount()
      },
    ],
    [
      'an unmount during a removal',
      async (s) => {
        await openOn(s.result)
        s.remove.mockReturnValueOnce(new Promise(() => {}))
        act(() => void s.result.current.confirm('whole'))
        s.unmount()
      },
    ],
  ]
  it.each(ENDS)('holds nothing after %s', async (_name, run) => {
    await run(setup())

    expect(held()).toBeNull()
  })
})

describe('chapterDeleteRefusalCopy', () => {
  it('names a chapter that is no longer the latest', () => {
    expect(chapterDeleteRefusalCopy('not-latest')).toBe('chapters:deleteConfirm.notLatest')
  })

  it('says a run is in flight', () => {
    expect(chapterDeleteRefusalCopy('in-flight')).toBe('reader:actions.blockedWhileGenerating')
  })

  it('reports every other refusal as a failed delete', () => {
    for (const code of ['not-found', 'no-close', 'integrity'] as const)
      expect(chapterDeleteRefusalCopy(code)).toBe('chapters:deleteConfirm.failed')
  })
})
