// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useSettingsPane } from './settings-pane-scroll'

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type Measured = (x: number, y: number, width: number, height: number) => void

/** A view whose measure answers when the test says. */
function measurable(y: number, height: number) {
  let answer: Measured | null = null
  return {
    node: { measureInWindow: (measured: Measured) => (answer = measured) } as unknown as View,
    answer: () => {
      if (answer === null) throw new Error('The view was not measured')
      answer(0, y, 400, height)
    },
  }
}

/** A pane 600 tall from 100 down the window, and a row 40 tall at 1000. */
function mount() {
  const scrollTo = vi.fn<(to: { y: number }) => void>()
  const pane = measurable(100, 600)
  const row = measurable(1000, 40)
  const { result } = renderHook(() => useSettingsPane())
  const scroller = { getNativeScrollRef: () => pane.node, scrollTo }
  result.current.scrollRef.current = scroller as unknown as ScrollView
  return {
    scrollTo,
    pane,
    row,
    land: () => result.current.paneScroll.scrollIntoView(row.node),
    hear: result.current.paneScroll.onUserAct,
    touch: () => result.current.onTouchStart?.(),
    scrolledTo: (y: number) =>
      result.current.onScroll?.({
        nativeEvent: { contentOffset: { x: 0, y } },
      } as NativeSyntheticEvent<NativeScrollEvent>),
  }
}

describe('a settings pane on native', () => {
  it('centres the view from where the pane stands, once both measures are in', () => {
    const screen = mount()
    screen.scrolledTo(50)

    screen.land()
    screen.pane.answer()
    expect(screen.scrollTo).not.toHaveBeenCalled()
    screen.row.answer()

    expect(screen.scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 670, animated: false })
  })

  it('leaves the pane where it is once it is touched between the measures', () => {
    const screen = mount()
    screen.land()
    screen.pane.answer()
    screen.touch()
    screen.row.answer()

    expect(screen.scrollTo).not.toHaveBeenCalled()
  })

  it('leaves it too when the touch comes before the first measure', () => {
    const screen = mount()
    screen.land()
    screen.touch()
    screen.pane.answer()
    screen.row.answer()

    expect(screen.scrollTo).not.toHaveBeenCalled()
  })

  it('scrolls for a landing asked for after the touch', () => {
    const screen = mount()
    screen.touch()
    screen.land()
    screen.pane.answer()
    screen.row.answer()

    expect(screen.scrollTo).toHaveBeenCalledTimes(1)
  })

  it('tells a landing of each touch until the landing ends, and reaches for no web input', () => {
    const listen = vi.spyOn(document, 'addEventListener')
    const screen = mount()
    const landing = new AbortController()
    const act = vi.fn<() => void>()
    screen.hear(act, landing.signal)
    expect(listen).not.toHaveBeenCalled()

    screen.touch()
    expect(act).toHaveBeenCalledTimes(1)
    landing.abort()
    screen.touch()

    expect(act).toHaveBeenCalledTimes(1)
  })
})
