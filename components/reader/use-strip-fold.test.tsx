// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { LayoutChangeEvent } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useStripFold } from './use-strip-fold'

type Touch = Parameters<ReturnType<typeof useStripFold>['columnHost']['onTouchStartCapture']>[0]

const keyboard = vi.hoisted(() => ({ height: 0, dismiss: vi.fn(async () => {}) }))
vi.mock('@/lib/keyboard', () => ({ dismissKeyboard: keyboard.dismiss }))
// The real hook hears nothing on web, which this project renders as.
vi.mock('@/hooks/use-keyboard-height', () => ({ useKeyboardHeight: () => keyboard.height }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}))

const laidOut = (height: number) =>
  ({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } }) as LayoutChangeEvent

const fingersDown = (count: number) =>
  ({ nativeEvent: { touches: Array.from({ length: count }) } }) as Touch

/** A 360 x 640 phone: a 300 dp keyboard leaves 224 of the column's 500 dp. */
function mount({ open = 230, composer = 180 } = {}) {
  const hook = renderHook(() => useStripFold())
  const run = (step: (fold: ReturnType<typeof useStripFold>) => void) =>
    act(() => step(hook.result.current))
  run((fold) => {
    fold.columnHost.onLayout(laidOut(500))
    fold.stripHost.onLayout(laidOut(open))
    fold.onComposerLayout(laidOut(composer))
  })
  return {
    collapsed: () => hook.result.current.collapsed,
    setKeyboard: (height: number) => {
      keyboard.height = height
      hook.rerender()
    },
    focus: () => run((fold) => fold.onComposerFocus()),
    blur: () => run((fold) => fold.onComposerBlur()),
    toggle: () => run((fold) => fold.toggleCollapsed()),
    // As the platform hands it down: through the column, then to the strip.
    touch: (fingers = 1) =>
      run((fold) => {
        fold.columnHost.onTouchStartCapture(fingersDown(fingers))
        fold.stripHost.onTouchStart()
      }),
    touchElsewhere: (fingers = 1) =>
      run((fold) => fold.columnHost.onTouchStartCapture(fingersDown(fingers))),
    refresh: (start: () => void) => run((fold) => fold.refreshInSight(start)),
    release: () => run((fold) => fold.stripHost.onTouchEnd()),
    cancelTouch: () => run((fold) => fold.stripHost.onTouchCancel()),
    layStrip: (height: number) => run((fold) => fold.stripHost.onLayout(laidOut(height))),
    layComposer: (height: number) => run((fold) => fold.onComposerLayout(laidOut(height))),
  }
}

beforeEach(() => {
  keyboard.height = 0
  keyboard.dismiss.mockClear()
})

afterEach(cleanup)

describe('useStripFold', () => {
  it("folds while the composer has the keyboard, and opens as it's gone", () => {
    const h = mount()
    expect(h.collapsed()).toBe(false)
    h.focus()
    expect(h.collapsed()).toBe(false)
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(true)
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(false)
  })

  // 224 dp over the keyboard, of which the reader keeps 1.
  it('stays open where the strip and the composer both fit', () => {
    const fits = mount({ open: 40, composer: 182 })
    fits.focus()
    fits.setKeyboard(300)
    expect(fits.collapsed()).toBe(false)

    keyboard.height = 0
    const short = mount({ open: 41, composer: 182 })
    short.focus()
    short.setKeyboard(300)
    expect(short.collapsed()).toBe(true)
  })

  it('folds once a growing draft takes its room', () => {
    const h = mount({ open: 40, composer: 160 })
    h.focus()
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(false)
    h.layComposer(200)
    expect(h.collapsed()).toBe(true)
  })

  it('takes a hidden strip or composer for no room gained', () => {
    const h = mount({ open: 120, composer: 120 })
    h.layStrip(0)
    h.layComposer(0)
    h.focus()
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(true)
  })

  it("stays open for a keyboard that isn't the composer's", () => {
    const h = mount()
    h.focus()
    h.blur()
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(false)
  })

  it('waits for the keyboard to go once the composer has lost focus', () => {
    const h = mount()
    h.focus()
    h.setKeyboard(300)
    h.blur()
    expect(h.collapsed()).toBe(true)
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(false)
  })

  it('leaves a strip opened over the keyboard open until that keyboard goes', () => {
    const h = mount()
    h.focus()
    h.setKeyboard(300)
    h.toggle()
    expect(h.collapsed()).toBe(false)
    h.layComposer(200)
    expect(h.collapsed()).toBe(false)

    h.setKeyboard(0)
    expect(h.collapsed()).toBe(false)
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(true)
  })

  it("keeps it open through a turn in an entry's editor on the same keyboard", () => {
    const h = mount()
    h.focus()
    h.setKeyboard(300)
    h.toggle()
    h.blur()
    h.layStrip(0)
    h.layComposer(0)
    expect(h.collapsed()).toBe(false)
    h.focus()
    expect(h.collapsed()).toBe(false)
  })

  it("keeps the user's own fold as the keyboard goes", () => {
    const h = mount()
    h.toggle()
    h.focus()
    h.setKeyboard(300)
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(true)

    h.setKeyboard(300)
    h.toggle()
    expect(h.collapsed()).toBe(false)
    h.toggle()
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(true)
  })

  it('opens a strip the user had folded, over the keyboard and after it', () => {
    const h = mount()
    h.toggle()
    h.focus()
    h.setKeyboard(300)
    h.toggle()
    h.layStrip(230)
    expect(h.collapsed()).toBe(false)
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(false)
  })

  it('never folds or opens under a finger on the strip', () => {
    const h = mount()
    h.focus()
    h.touch()
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(false)
    h.release()
    expect(h.collapsed()).toBe(true)

    h.touch()
    h.setKeyboard(0)
    expect(h.collapsed()).toBe(true)
    h.cancelTouch()
    expect(h.collapsed()).toBe(false)
  })

  // A refresh draws the chips anew: the lift goes to a view that is gone.
  it('folds again after a lift it never heard of', () => {
    const h = mount()
    h.touch()
    h.focus()
    h.touchElsewhere()
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(true)
  })

  it('holds for a finger still on the strip as another comes down', () => {
    const h = mount()
    h.focus()
    h.touch()
    h.touchElsewhere(2)
    h.setKeyboard(300)
    expect(h.collapsed()).toBe(false)
    h.release()
    expect(h.collapsed()).toBe(true)
  })

  describe('a refresh from the heading', () => {
    it('starts, then closes the keyboard, over which the run would be out of sight', () => {
      const h = mount()
      h.focus()
      h.setKeyboard(300)
      const start = vi.fn(() => expect(keyboard.dismiss).not.toHaveBeenCalled())
      h.refresh(start)
      expect(start).toHaveBeenCalledTimes(1)
      expect(keyboard.dismiss).toHaveBeenCalledTimes(1)
    })

    it('leaves the keyboard over an open strip, and over one the user folded', () => {
      const start = vi.fn()
      const h = mount()
      h.refresh(start)
      h.focus()
      h.setKeyboard(300)
      h.toggle()
      h.refresh(start)
      h.toggle()
      h.refresh(start)
      expect(start).toHaveBeenCalledTimes(3)
      expect(keyboard.dismiss).not.toHaveBeenCalled()
    })
  })
})
