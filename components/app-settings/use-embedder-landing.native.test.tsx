// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { useEmbedderLanding } from './use-embedder-landing'

const native = vi.hoisted(() => ({
  sendAccessibilityEvent: vi.fn(),
  scrollIntoView: vi.fn(),
  acts: new Set<() => void>(),
}))

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object; AccessibilityInfo: object }>()
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android' },
    AccessibilityInfo: {
      ...rn.AccessibilityInfo,
      sendAccessibilityEvent: native.sendAccessibilityEvent,
    },
  }
})
const pane = vi.hoisted(() => ({
  scrollIntoView: native.scrollIntoView,
  onUserAct: (act: () => void, signal: AbortSignal) => {
    native.acts.add(act)
    signal.addEventListener('abort', () => native.acts.delete(act))
  },
}))
vi.mock('@/components/shells/settings-pane-scroll', () => ({
  useSettingsPaneScroll: () => pane,
}))

/** A touch of the pane. */
const touch = () => act(() => [...native.acts].forEach((heard) => heard()))

const HEAD = {} as View
const NONE: SettingsLinkRequest = { seq: 0, link: { tab: null, request: null } }
const ASKED: SettingsLinkRequest = {
  seq: 1,
  link: { tab: 'memory', request: { kind: 'embedder' } },
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  native.sendAccessibilityEvent.mockClear()
  native.scrollIntoView.mockClear()
})

function arrived() {
  const view = renderHook(
    (linkRequest: SettingsLinkRequest) => useEmbedderLanding({ linkRequest, active: true }),
    { initialProps: NONE },
  )
  view.result.current.headRef.current = HEAD
  view.rerender(ASKED)
  return view.result
}

function landed() {
  const landing = arrived()
  act(() => vi.advanceTimersByTime(100))
  return landing
}

describe('the embedder landing on native', () => {
  it("scrolls to the head, then moves the screen reader's focus to it", () => {
    landed()

    expect(native.scrollIntoView).toHaveBeenCalledExactlyOnceWith(HEAD)
    expect(native.sendAccessibilityEvent).toHaveBeenCalledExactlyOnceWith(HEAD, 'focus')
    expect(native.scrollIntoView.mock.invocationCallOrder[0]).toBeLessThan(
      native.sendAccessibilityEvent.mock.invocationCallOrder[0]!,
    )
  })

  it('follows growth until the pane is touched', () => {
    const landing = landed()
    const grow = () => {
      act(() => landing.current.onLayoutAbove())
      act(() => vi.advanceTimersByTime(100))
    }
    grow()
    expect(native.scrollIntoView).toHaveBeenCalledTimes(2)

    touch()
    grow()

    expect(native.scrollIntoView).toHaveBeenCalledTimes(2)
  })

  it('lands nowhere after a touch before the first frame', () => {
    arrived()

    touch()
    act(() => vi.advanceTimersByTime(100))

    expect(native.scrollIntoView).not.toHaveBeenCalled()
    expect(native.sendAccessibilityEvent).not.toHaveBeenCalled()
  })
})
