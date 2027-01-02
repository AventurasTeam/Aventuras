// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chapterOverlaysStore } from '@/lib/stores'

import { useChapterRegenerateConfirm } from './use-chapter-regenerate-confirm'

type Start = Parameters<typeof useChapterRegenerateConfirm>[0]['start']

const TRAIL = { id: 'chap_2', sequenceNumber: 2, tokenCount: 12_140 }
const KEEP = { id: 'chap_3', sequenceNumber: 3, tokenCount: 840 }

function setup() {
  const lore: { model: string | null } = { model: 'gemma-4-26b' }
  const start = vi.fn<Start>(async () => {})
  const { result, rerender, unmount } = renderHook(
    ({ active }: { active: boolean }) =>
      useChapterRegenerateConfirm({ active, modelOf: () => lore.model, start }),
    { initialProps: { active: true } },
  )
  return { result, rerender, unmount, start, lore }
}

type Setup = ReturnType<typeof setup>

beforeEach(() => {
  chapterOverlaysStore.__reset()
})
afterEach(() => {
  cleanup()
})

describe('useChapterRegenerateConfirm: opening and closing', () => {
  it('opens on the pressed chapter, with the model as it resolves at that moment', () => {
    const { result, rerender, lore } = setup()
    expect(result.current.target).toBeNull()

    act(() => result.current.open(TRAIL))
    const opened = { chapterId: 'chap_2', chapterNumber: 2, tokens: 12_140, model: 'gemma-4-26b' }
    expect(result.current.target).toEqual(opened)

    lore.model = null
    rerender({ active: true })
    expect(result.current.target).toEqual(opened)

    act(() => result.current.open(KEEP))
    expect(result.current.target).toEqual({
      chapterId: 'chap_3',
      chapterNumber: 3,
      tokens: 840,
      model: null,
    })
  })

  // A host builds these anew on a render, over that render's settings: a kept one reads old ones.
  it('reads the model and starts through the callbacks of the latest render', () => {
    const started: (string | null)[] = []
    const { result, rerender } = renderHook(
      ({ model }: { model: string | null }) =>
        useChapterRegenerateConfirm({
          active: true,
          modelOf: () => model,
          start: async () => {
            started.push(model)
          },
        }),
      { initialProps: { model: null as string | null } },
    )

    rerender({ model: 'loaded' })
    act(() => result.current.open(TRAIL))
    expect(result.current.target?.model).toBe('loaded')

    rerender({ model: 'later' })
    act(() => result.current.confirm())
    expect(started).toEqual(['later'])
  })

  it('closes when the screen loses focus, and stays closed when it returns', () => {
    const { result, rerender, start } = setup()
    act(() => result.current.open(TRAIL))

    rerender({ active: false })
    expect(result.current.target).toBeNull()

    rerender({ active: true })
    expect(result.current.target).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  // The route opens it through its save guard, whose Save resolves after the press.
  it('opens nothing once the screen has lost focus, and nothing when it returns', () => {
    const { result, rerender } = setup()
    rerender({ active: false })

    act(() => result.current.open(TRAIL))
    expect(result.current.target).toBeNull()

    rerender({ active: true })
    expect(result.current.target).toBeNull()
  })

  it('closes when the review window opens over it, and stays closed after the window goes', () => {
    const { result } = setup()
    act(() => result.current.open(TRAIL))

    act(() => {
      chapterOverlaysStore.openReviewWindow({ branchId: 'br_1', chapterId: 'chap_2' })
    })
    expect(result.current.target).toBeNull()

    act(() => chapterOverlaysStore.closeReviewWindow())
    expect(result.current.target).toBeNull()
  })

  it.each([
    ['a dismiss', ({ result }: Setup) => act(() => result.current.dismiss())],
    ['a confirm', ({ result }: Setup) => act(() => result.current.confirm())],
    ['an unmount', ({ unmount }: Setup) => unmount()],
  ])('leaves nothing held in the overlays store after %s', (_name, end) => {
    const host = setup()
    act(() => host.result.current.open(TRAIL))
    expect(chapterOverlaysStore.getState().cardConfirm).not.toBeNull()

    end(host)

    expect(chapterOverlaysStore.getState().cardConfirm).toBeNull()
  })
})

describe('useChapterRegenerateConfirm: starting', () => {
  it('closes before the start resolves', async () => {
    const { result, start } = setup()
    const run = Promise.withResolvers<void>()
    start.mockReturnValueOnce(run.promise)
    act(() => result.current.open(TRAIL))

    act(() => result.current.confirm())

    expect(start).toHaveBeenCalledExactlyOnceWith({ chapterId: 'chap_2', chapterNumber: 2 })
    expect(result.current.target).toBeNull()

    await act(async () => {
      run.resolve()
    })
    expect(result.current.target).toBeNull()
  })

  it('starts once for two presses in one frame', () => {
    const { result, start } = setup()
    act(() => result.current.open(TRAIL))

    act(() => {
      result.current.confirm()
      result.current.confirm()
    })

    expect(start).toHaveBeenCalledTimes(1)
  })

  it('starts nothing for a press in the frame that dismissed it', () => {
    const { result, start } = setup()
    act(() => result.current.open(TRAIL))

    act(() => {
      result.current.dismiss()
      result.current.confirm()
    })

    expect(result.current.target).toBeNull()
    expect(start).not.toHaveBeenCalled()
  })

  it('starts nothing with nothing open', () => {
    const { result, start } = setup()

    act(() => result.current.confirm())

    expect(start).not.toHaveBeenCalled()
  })
})
