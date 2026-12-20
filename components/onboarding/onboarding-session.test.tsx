// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { OnboardingBasics } from '@/lib/actions'
import { resolveStoredUiLanguage } from '@/lib/i18n'

import type { OnboardingLanding } from './onboarding-machine'
import {
  __resetOnboardingSession,
  clearPendingLanding,
  handOverBasics,
  markOnboardingExited,
  setPendingLanding,
  takePendingLanding,
  useHandedOverBasics,
  useOnboardingExited,
} from './onboarding-session'

const PICKS: OnboardingBasics = {
  themeId: 'parchment',
  density: 'compact',
  uiLanguage: resolveStoredUiLanguage('en'),
}
const TOAST: OnboardingLanding = {
  kind: 'toast',
  providerType: 'openrouter',
  modelId: 'qwen/qwen3-32b',
}

beforeEach(() => {
  __resetOnboardingSession()
})

afterEach(() => {
  cleanup()
  __resetOnboardingSession()
})

describe("Step 1's hand-off across the rebuild", () => {
  it('opens the next mount on the handed-over picks and empties the holder after its effect', () => {
    handOverBasics(PICKS)

    const first = renderHook(() => useHandedOverBasics())
    expect(first.result.current).toBe(PICKS)
    first.unmount()

    const second = renderHook(() => useHandedOverBasics())
    expect(second.result.current).toBeNull()
  })

  it('keeps what its first render read after the holder empties', () => {
    handOverBasics(PICKS)

    const { result, rerender } = renderHook(() => useHandedOverBasics())
    rerender()

    expect(result.current).toBe(PICKS)
  })

  it("reads the same picks on both of strict mode's renders", () => {
    handOverBasics(PICKS)
    const seen: (OnboardingBasics | null)[] = []

    const { result } = renderHook(
      () => {
        const basics = useHandedOverBasics()
        seen.push(basics)
        return basics
      },
      { wrapper: StrictMode },
    )

    expect(seen.length).toBeGreaterThanOrEqual(2)
    expect(seen.every((basics) => basics === PICKS)).toBe(true)
    expect(result.current).toBe(PICKS)
  })

  it('opens a mount with nothing handed over on null', () => {
    expect(renderHook(() => useHandedOverBasics()).result.current).toBeNull()
  })
})

describe('the pending landing', () => {
  it('is taken once, then reads null', () => {
    setPendingLanding(TOAST)

    expect(takePendingLanding()).toBe(TOAST)
    expect(takePendingLanding()).toBeNull()
  })

  it('reads null once cleared', () => {
    setPendingLanding({ kind: 'story-list' })
    clearPendingLanding()

    expect(takePendingLanding()).toBeNull()
  })

  it('holds the newest landing set', () => {
    setPendingLanding({ kind: 'story-list' })
    setPendingLanding(TOAST)

    expect(takePendingLanding()).toBe(TOAST)
  })
})

describe('the exited flag', () => {
  it('re-renders its readers when it flips', () => {
    const { result } = renderHook(() => useOnboardingExited())
    expect(result.current).toBe(false)

    act(() => {
      markOnboardingExited()
    })

    expect(result.current).toBe(true)
  })

  it('clears with the rest of the session for tests', () => {
    handOverBasics(PICKS)
    setPendingLanding(TOAST)
    const { result } = renderHook(() => useOnboardingExited())
    act(() => {
      markOnboardingExited()
    })

    act(() => {
      __resetOnboardingSession()
    })

    expect(result.current).toBe(false)
    expect(takePendingLanding()).toBeNull()
    expect(renderHook(() => useHandedOverBasics()).result.current).toBeNull()
  })
})
