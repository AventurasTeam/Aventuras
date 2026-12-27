// @vitest-environment jsdom
import { cleanup, render, renderHook, type RenderResult } from '@testing-library/react'
import type { Context } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { blockingOverlaysStore, useRegisteredOverlay } from '@/lib/stores'

import { mouseBackStep } from './mouse-back-step'
import { useMasterDetailBack } from './use-master-detail-back'

const platform = vi.hoisted(() => ({ os: 'web' }))
const back = vi.hoisted(() => {
  const handlers: (() => boolean)[] = []
  return {
    handlers,
    addEventListener: vi.fn((_event: string, handler: () => boolean) => {
      handlers.push(handler)
      return { remove: () => handlers.splice(handlers.indexOf(handler), 1) }
    }),
  }
})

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
    BackHandler: { addEventListener: back.addEventListener },
  }
})

// The real useFocusEffect needs a mounted navigator: a context stands in for the screen's focus.
vi.mock('expo-router', async () => {
  const { createContext, useContext, useEffect } = await import('react')
  const Focused = createContext(true)
  return {
    Focused,
    useFocusEffect: (effect: () => void | (() => void)) => {
      const focused = useContext(Focused)
      useEffect(() => (focused ? effect() : undefined), [effect, focused])
    },
  }
})
const { Focused } = (await import('expo-router')) as unknown as { Focused: Context<boolean> }

// BackHandler runs the latest registration first and stops at the first `true`.
function pressBack(): boolean {
  return [...back.handlers].reverse().some((handler) => handler())
}

const step = vi.fn()

function Surface({ canCollapse, onCollapse }: { canCollapse: boolean; onCollapse: () => void }) {
  useMasterDetailBack(canCollapse, onCollapse)
  return null
}

const surface = (focused: boolean, canCollapse: boolean, onCollapse: () => void = step) => (
  <Focused.Provider value={focused}>
    <Surface canCollapse={canCollapse} onCollapse={onCollapse} />
  </Focused.Provider>
)

beforeEach(() => {
  platform.os = 'android'
  back.handlers.length = 0
  back.addEventListener.mockClear()
  step.mockClear()
  blockingOverlaysStore.__reset()
})

afterEach(() => {
  cleanup()
  blockingOverlaysStore.__reset()
})

describe('useMasterDetailBack', () => {
  it('collapses and consumes back while it can collapse', () => {
    const onCollapse = vi.fn()
    renderHook(() => useMasterDetailBack(true, onCollapse))
    expect(pressBack()).toBe(true)
    expect(onCollapse).toHaveBeenCalledTimes(1)
  })

  it('falls through to the route pop when it cannot collapse', () => {
    const onCollapse = vi.fn()
    renderHook(() => useMasterDetailBack(false, onCollapse))
    expect(pressBack()).toBe(false)
    expect(onCollapse).not.toHaveBeenCalled()
  })

  it('yields to a blocking overlay that registered its own handler first', () => {
    const closeOverlay = vi.fn(() => true)
    back.handlers.push(closeOverlay)
    renderHook(() => useRegisteredOverlay(true))
    const onCollapse = vi.fn()
    renderHook(() => useMasterDetailBack(true, onCollapse))

    expect(pressBack()).toBe(true)
    expect(closeOverlay).toHaveBeenCalledTimes(1)
    expect(onCollapse).not.toHaveBeenCalled()
  })
})

describe('useMasterDetailBack on web', () => {
  beforeEach(() => {
    platform.os = 'web'
  })

  it('holds its handler for the mouse while focused and able to collapse', () => {
    render(surface(true, true))
    mouseBackStep()?.()
    expect(step).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['focus', false, true],
    ['anything to collapse', true, false],
  ])('holds nothing without %s', (_missing, focused, canCollapse) => {
    render(surface(focused, canCollapse))
    expect(mouseBackStep()).toBeNull()
  })

  it.each<[string, (view: RenderResult) => void]>([
    ['on blur', (view) => view.rerender(surface(false, true))],
    ['when the condition drops', (view) => view.rerender(surface(true, false))],
    ['on unmount', (view) => view.unmount()],
  ])('releases its step %s', (_when, leave) => {
    const view = render(surface(true, true))
    expect(mouseBackStep()).not.toBeNull()
    leave(view)
    expect(mouseBackStep()).toBeNull()
  })

  it('holds its step again as the screen regains the focus', () => {
    const view = render(surface(true, true))
    view.rerender(surface(false, true))
    view.rerender(surface(true, true))
    expect(mouseBackStep()).not.toBeNull()
  })

  // A Stack keeps the screen below mounted, and its condition can turn true while it is covered.
  it("holds the focused screen's step of two mounted", () => {
    const below = vi.fn()
    const lower = render(surface(false, false, below))
    const upper = render(surface(true, true))
    lower.rerender(surface(false, true, below))
    mouseBackStep()?.()
    expect(step).toHaveBeenCalledTimes(1)
    expect(below).not.toHaveBeenCalled()

    upper.unmount()
    expect(mouseBackStep()).toBeNull()
    lower.rerender(surface(true, true, below))
    mouseBackStep()?.()
    expect(below).toHaveBeenCalledTimes(1)
    expect(step).toHaveBeenCalledTimes(1)
  })

  it("runs the last render's handler", () => {
    const latest = vi.fn()
    const view = render(surface(true, true))
    view.rerender(surface(true, true, latest))
    mouseBackStep()?.()
    expect(latest).toHaveBeenCalledTimes(1)
    expect(step).not.toHaveBeenCalled()
  })

  // RN-Web's shim logs an error on every subscribe.
  it('never subscribes to BackHandler', () => {
    const view = render(surface(true, true))
    view.rerender(surface(true, false))
    view.rerender(surface(false, true))
    view.rerender(surface(true, true))
    expect(back.addEventListener).not.toHaveBeenCalled()
  })

  it('holds and subscribes to nothing on a third platform', () => {
    platform.os = 'ios'
    render(surface(true, true))
    expect(mouseBackStep()).toBeNull()
    expect(back.addEventListener).not.toHaveBeenCalled()
  })
})
