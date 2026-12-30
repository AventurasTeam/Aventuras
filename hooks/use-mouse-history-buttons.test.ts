// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useRegisteredOverlay } from '@/lib/stores'

import { holdMouseBackStep } from './mouse-back-step'
import { isMouseBackInert, useInertMouseBack } from './use-inert-mouse-back'
import { useMouseHistoryButtons } from './use-mouse-history-buttons'

const platform = vi.hoisted(() => ({ os: 'web' }))
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<{ Platform: object }>()
  return {
    ...actual,
    Platform: {
      ...actual.Platform,
      get OS() {
        return platform.os
      },
    },
  }
})

const router = vi.hoisted(() => ({ back: vi.fn(), canGoBack: vi.fn(() => true) }))
vi.mock('expo-router', () => ({ useRouter: () => router }))

// Electron goes back or forward in history on these buttons' mouseup unless it's cancelled.
function mouseUp(button: number): boolean {
  const event = new MouseEvent('mouseup', { button, bubbles: true, cancelable: true })
  document.body.dispatchEvent(event)
  return event.defaultPrevented
}

// A press a surface hears here closes it (Radix's outside press), before the mouseup decides.
function pressReachesDocument(button: number): boolean {
  const heard = vi.fn()
  document.addEventListener('pointerdown', heard)
  document.body.dispatchEvent(new MouseEvent('pointerdown', { button, bubbles: true }))
  document.removeEventListener('pointerdown', heard)
  return heard.mock.calls.length > 0
}

function mouseDown(button: number): boolean {
  const event = new MouseEvent('mousedown', { button, bubbles: true, cancelable: true })
  document.body.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => {
  platform.os = 'web'
  router.back.mockClear()
  router.canGoBack.mockReturnValue(true)
})

const releases: (() => void)[] = []

function holdStep() {
  const step = vi.fn()
  releases.push(holdMouseBackStep(step))
  return step
}

afterEach(() => {
  cleanup()
  for (const release of releases.splice(0)) release()
})

describe('useMouseHistoryButtons', () => {
  it('cancels Back and takes the app’s own back instead', () => {
    renderHook(() => useMouseHistoryButtons())
    expect(mouseUp(3)).toBe(true)
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  it('cancels Forward and goes nowhere', () => {
    renderHook(() => useMouseHistoryButtons())
    expect(mouseUp(4)).toBe(true)
    expect(router.back).not.toHaveBeenCalled()
  })

  it.each([0, 1, 2])('leaves button %s alone', (button) => {
    renderHook(() => useMouseHistoryButtons())
    expect(mouseUp(button)).toBe(false)
  })

  it.each([3, 4])('keeps the press of button %s from closing what is open', (button) => {
    renderHook(() => useMouseHistoryButtons())
    expect(pressReachesDocument(button)).toBe(false)
    // Focus moving out of a popover closes it too.
    const overlay = renderHook(() => useRegisteredOverlay(true))
    expect(mouseDown(button)).toBe(true)
    overlay.unmount()
    renderHook(() => useInertMouseBack(true))
    expect(mouseDown(button)).toBe(true)
  })

  // A tag typed but not entered commits on blur: with the focus kept, the guard would see no edit
  // to ask about and the tag would be lost.
  it.each([3, 4])('lets the press of button %s blur a field with nothing up', (button) => {
    renderHook(() => useMouseHistoryButtons())
    expect(mouseDown(button)).toBe(false)
  })

  it.each([0, 1, 2])('leaves the press of button %s alone', (button) => {
    renderHook(() => useMouseHistoryButtons())
    expect(pressReachesDocument(button)).toBe(true)
    expect(mouseDown(button)).toBe(false)
  })

  it('goes back nowhere while an overlay is up, and again once it closes', () => {
    renderHook(() => useMouseHistoryButtons())
    const overlay = renderHook(({ open }) => useRegisteredOverlay(open), {
      initialProps: { open: true },
    })
    expect(mouseUp(3)).toBe(true)
    expect(router.back).not.toHaveBeenCalled()
    overlay.rerender({ open: false })
    mouseUp(3)
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  it('goes back nowhere at the root', () => {
    router.canGoBack.mockReturnValue(false)
    renderHook(() => useMouseHistoryButtons())
    expect(mouseUp(3)).toBe(true)
    expect(router.back).not.toHaveBeenCalled()
  })

  it('cancels nothing off web', () => {
    platform.os = 'android'
    renderHook(() => useMouseHistoryButtons())
    expect(mouseUp(3)).toBe(false)
    expect(pressReachesDocument(3)).toBe(true)
    expect(mouseDown(3)).toBe(false)
    expect(router.back).not.toHaveBeenCalled()
  })

  it("runs a held step in place of the router's back, and that again once it is released", () => {
    renderHook(() => useMouseHistoryButtons())
    const step = holdStep()
    expect(mouseUp(3)).toBe(true)
    expect(step).toHaveBeenCalledTimes(1)
    expect(router.back).not.toHaveBeenCalled()

    for (const release of releases.splice(0)) release()
    mouseUp(3)
    expect(step).toHaveBeenCalledTimes(1)
    expect(router.back).toHaveBeenCalledTimes(1)
  })

  // Onboarding opens at the root, and its second step goes back to the first.
  it('runs a held step with nothing beneath the screen', () => {
    router.canGoBack.mockReturnValue(false)
    renderHook(() => useMouseHistoryButtons())
    const step = holdStep()
    mouseUp(3)
    expect(step).toHaveBeenCalledTimes(1)
    expect(router.back).not.toHaveBeenCalled()
  })

  it('runs no step while an overlay is up or a surface holds Back inert', () => {
    renderHook(() => useMouseHistoryButtons())
    const step = holdStep()
    const overlay = renderHook(() => useRegisteredOverlay(true))
    mouseUp(3)
    overlay.unmount()
    const inert = renderHook(() => useInertMouseBack(true))
    mouseUp(3)
    inert.unmount()
    expect(step).not.toHaveBeenCalled()
    expect(router.back).not.toHaveBeenCalled()

    mouseUp(3)
    expect(step).toHaveBeenCalledTimes(1)
  })

  it('runs no step on Forward', () => {
    renderHook(() => useMouseHistoryButtons())
    const step = holdStep()
    expect(mouseUp(4)).toBe(true)
    expect(step).not.toHaveBeenCalled()
  })
})

describe('useInertMouseBack', () => {
  it('holds Back inert only while active, and the buttons go nowhere meanwhile', () => {
    renderHook(() => useMouseHistoryButtons())
    const hook = renderHook(({ on }: { on: boolean }) => useInertMouseBack(on), {
      initialProps: { on: false },
    })
    expect(isMouseBackInert()).toBe(false)
    hook.rerender({ on: true })
    expect(isMouseBackInert()).toBe(true)
    expect(mouseUp(3)).toBe(true)
    expect(router.back).not.toHaveBeenCalled()
    hook.rerender({ on: false })
    expect(isMouseBackInert()).toBe(false)
  })

  it('stays inert while a second surface holds it after the first lets go', () => {
    const first = renderHook(({ on }: { on: boolean }) => useInertMouseBack(on), {
      initialProps: { on: true },
    })
    const second = renderHook(() => useInertMouseBack(true))
    act(() => first.rerender({ on: false }))
    expect(isMouseBackInert()).toBe(true)
    second.unmount()
    expect(isMouseBackInert()).toBe(false)
  })
})
