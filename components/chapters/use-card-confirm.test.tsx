// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChapterDeletePreview } from '@/lib/actions'
import { chapterOverlaysStore, generationStore } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { useChapterDeleteConfirm } from './use-chapter-delete-confirm'
import { useChapterRegenerateConfirm } from './use-chapter-regenerate-confirm'

vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn() } }))

const PREVIEW: ChapterDeletePreview = {
  chapterNumber: 2,
  createdLore: { count: 0, userEdited: false },
  otherChanges: 0,
  turnsSince: 0,
  after: 'waits',
}
const ROW = { id: 'chap_2', sequenceNumber: 2, tokenCount: 840 }
const CHAPTER = { branchId: 'br_1', chapterId: 'chap_2' }

type Press = 'delete' | 'regenerate' | 'rerun' | 'close' | 'review'

// Both of the route's confirms over the real store, whose requests the root host shows the rest by.
function timeline() {
  const reading = Promise.withResolvers<ChapterDeletePreview>()
  const commits: Press[][] = []
  const { result, rerender, unmount } = renderHook(
    ({ active }: { active: boolean }) => {
      const del = useChapterDeleteConfirm({
        branchId: 'br_1',
        active,
        loadPreview: () => reading.promise,
        remove: async () => ({ status: 'ok' }),
        resync: async () => undefined,
      })
      const regen = useChapterRegenerateConfirm({
        active,
        modelOf: () => null,
        start: async () => {},
      })
      const held = chapterOverlaysStore.useOverlays((s) => s)
      const up: Press[] = []
      if (del.target != null) up.push('delete')
      if (regen.target != null) up.push('regenerate')
      if (held.rerunConfirm != null) up.push('rerun')
      if (held.closeModal != null) up.push('close')
      if (held.review != null) up.push('review')
      useLayoutEffect(() => {
        commits.push(up)
      })
      return { del, regen, up }
    },
    { initialProps: { active: true } },
  )
  const press = (which: Press) => {
    if (which === 'delete') void result.current.del.open('chap_2')
    else if (which === 'regenerate') result.current.regen.open(ROW)
    else if (which === 'rerun') chapterOverlaysStore.openRerunConfirm(CHAPTER)
    else if (which === 'close') chapterOverlaysStore.openCloseModal({ branchId: 'br_1' })
    else chapterOverlaysStore.openReviewWindow(CHAPTER)
  }
  const land = () =>
    act(async () => {
      reading.resolve(PREVIEW)
    })
  return { result, rerender, unmount, press, land, reading, commits }
}

beforeEach(() => {
  generationStore.__reset()
  chapterOverlaysStore.__reset()
  vi.mocked(toast.error).mockClear()
})
afterEach(() => {
  cleanup()
})

// chapter-timeline.md → Per-card actions: the last press wins, but a held re-run request refuses
// the others.
const PAIRS: [first: Press, second: Press, up: Press][] = [
  ['delete', 'regenerate', 'regenerate'],
  ['delete', 'rerun', 'rerun'],
  ['delete', 'close', 'close'],
  ['delete', 'review', 'review'],
  ['regenerate', 'delete', 'delete'],
  ['regenerate', 'rerun', 'rerun'],
  ['regenerate', 'close', 'close'],
  ['regenerate', 'review', 'review'],
  ['close', 'delete', 'delete'],
  ['close', 'regenerate', 'regenerate'],
  ['close', 'rerun', 'rerun'],
  ['close', 'review', 'review'],
  ['review', 'delete', 'delete'],
  ['review', 'regenerate', 'regenerate'],
  ['review', 'rerun', 'rerun'],
  ['review', 'close', 'close'],
  ['rerun', 'delete', 'rerun'],
  ['rerun', 'regenerate', 'rerun'],
  ['rerun', 'close', 'rerun'],
  ['rerun', 'review', 'rerun'],
]

describe('the Chapter Timeline shows one overlay at a time', () => {
  it.each(PAIRS)(
    '%s, then %s, before the first read lands: %s alone',
    async (first, second, up) => {
      const { result, press, land, commits } = timeline()

      act(() => press(first))
      act(() => press(second))
      await land()

      expect(result.current.up).toEqual([up])
      expect(commits.filter((shown) => shown.length > 1)).toEqual([])
    },
  )

  it.each(PAIRS)('%s and %s in one tick: %s alone, and nothing else shows', async (...pair) => {
    const [first, second, up] = pair
    const { press, land, commits } = timeline()

    act(() => {
      press(first)
      press(second)
    })
    await land()

    expect(commits.at(-1)).toEqual([up])
    expect(commits.flat().filter((shown) => shown !== up)).toEqual([])
  })

  it('shows nothing of a delete whose read lands in the tick of the press after it', async () => {
    const { press, reading, commits } = timeline()
    act(() => press('delete'))

    await act(async () => {
      reading.resolve(PREVIEW)
      await reading.promise
      press('regenerate')
    })

    expect(commits.at(-1)).toEqual(['regenerate'])
    expect(commits.flat()).not.toContain('delete')
  })

  it('says nothing of a delete whose read fails after another press took its place', async () => {
    const { press, reading } = timeline()

    await act(async () => {
      press('delete')
      press('regenerate')
      reading.reject(new Error('database is locked'))
    })

    expect(toast.error).not.toHaveBeenCalled()
  })

  // A Stack can hold another branch's Timeline under this one, its hooks still subscribed.
  it('opens over a Timeline mounted beneath it, which takes nothing from it, unmounting included', async () => {
    const beneath = timeline()
    beneath.rerender({ active: false })
    const top = timeline()

    act(() => top.press('delete'))
    await top.land()
    expect(top.result.current.up).toEqual(['delete'])
    beneath.unmount()
    expect(top.result.current.up).toEqual(['delete'])

    act(() => top.press('regenerate'))
    expect(top.result.current.up).toEqual(['regenerate'])
  })

  // A guard's Save on a card can press after the screen has lost focus.
  it.each<Press>(['delete', 'regenerate'])(
    'a %s pressed on a Timeline without focus leaves the focused screen its overlay',
    async (which) => {
      const beneath = timeline()
      beneath.rerender({ active: false })
      const top = timeline()
      act(() => top.press('review'))

      act(() => beneath.press(which))
      await beneath.land()

      expect(top.result.current.up).toEqual(['review'])
      expect(beneath.commits.flat()).not.toContain(which)
      expect(toast.error).not.toHaveBeenCalled()
    },
  )
})
