// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useMinuteNow } from './use-minute-now'

// Stubbed: importing the real package reaches react-native's Flow source, which the unit bundler
// can't parse. Only the context is needed.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

function stubNavigation() {
  const listeners = new Map<string, Set<() => void>>()
  let focused = true
  return {
    isFocused: () => focused,
    addListener: (event: string, cb: () => void) => {
      const set = listeners.get(event) ?? new Set<() => void>()
      set.add(cb)
      listeners.set(event, set)
      return () => set.delete(cb)
    },
    emit(event: 'focus' | 'blur') {
      focused = event === 'focus'
      act(() => listeners.get(event)?.forEach((cb) => cb()))
    },
  }
}

function renderNow(navigation = stubNavigation()) {
  let renders = 0
  const hook = renderHook(
    () => {
      renders += 1
      return useMinuteNow()
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation as unknown as NavigationValue}>
          {children}
        </NavigationContext.Provider>
      ),
    },
  )
  return { ...hook, navigation, renders: () => renders }
}

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useMinuteNow', () => {
  it('moves once each minute', () => {
    const { result } = renderNow()
    expect(result.current).toBe(1_000_000)

    pass(59_999)
    expect(result.current).toBe(1_000_000)
    pass(1)
    expect(result.current).toBe(1_060_000)
    pass(60_000)
    expect(result.current).toBe(1_120_000)
  })

  it('renders once at mount, though the clock has moved by the time its effect runs', () => {
    let clock = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1))

    const { renders } = renderNow()

    expect(renders()).toBe(1)
  })

  it('rests under a covering screen and catches up as it shows', () => {
    const { result, navigation, renders } = renderNow()
    navigation.emit('blur')
    const covered = renders()

    pass(300_000)
    expect(renders()).toBe(covered)
    expect(result.current).toBe(1_000_000)

    navigation.emit('focus')
    expect(result.current).toBe(1_300_000)
    pass(60_000)
    expect(result.current).toBe(1_360_000)
  })

  it('leaves no timer behind', () => {
    const { unmount } = renderNow()
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })
})
