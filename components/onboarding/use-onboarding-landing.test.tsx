// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { settingsTabHref } from '@/components/app-settings/settings-links'

import {
  __resetOnboardingSession,
  setPendingLanding,
  takePendingLanding,
} from './onboarding-session'
import { useOnboardingLanding } from './use-onboarding-landing'

const nav = vi.hoisted(() => ({
  router: { push: vi.fn() },
  focusEffect: null as null | (() => void | (() => void)),
  runOnMount: false,
}))
const toasts = vi.hoisted(() => ({ success: vi.fn() }))

// The effect runs only when a test calls focus(), each call standing for the story list gaining
// focus, as expo-router's useFocusEffect runs it on every focus. With runOnMount it also runs
// from a mount effect, as expo-router's does for a screen focused when it mounts.
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    useRouter: () => nav.router,
    useFocusEffect: (effect: () => void | (() => void)) => {
      nav.focusEffect = effect
      useEffect(() => (nav.runOnMount ? effect() : undefined), [effect])
    },
  }
})
vi.mock('@/lib/toast', () => ({ toast: toasts }))

function focus(): void {
  if (nav.focusEffect === null) throw new Error('the hook registered no focus effect')
  nav.focusEffect()
}

beforeEach(() => {
  __resetOnboardingSession()
  nav.router.push.mockClear()
  nav.focusEffect = null
  nav.runOnMount = false
  toasts.success.mockClear()
})

afterEach(() => {
  cleanup()
})

describe('useOnboardingLanding', () => {
  it('pushes a settings landing on the first focus and nothing on the next', () => {
    const href = settingsTabHref('profiles')
    setPendingLanding({ kind: 'settings', href })
    renderHook(() => useOnboardingLanding())

    focus()
    focus()

    expect(nav.router.push).toHaveBeenCalledTimes(1)
    expect(nav.router.push).toHaveBeenCalledWith(href)
    expect(toasts.success).not.toHaveBeenCalled()
  })

  it('shows the connected toast naming the type and the model, once', () => {
    setPendingLanding({ kind: 'toast', providerType: 'openrouter', modelId: 'z-ai/glm-5.3' })
    renderHook(() => useOnboardingLanding())

    focus()
    focus()

    expect(toasts.success).toHaveBeenCalledTimes(1)
    expect(toasts.success).toHaveBeenCalledWith(
      'OpenRouter connected. Default model: z-ai/glm-5.3. Change anytime in Settings.',
    )
    expect(nav.router.push).not.toHaveBeenCalled()
  })

  it("names an OpenAI-compatible provider by the type's name", () => {
    setPendingLanding({
      kind: 'toast',
      providerType: 'openai-compatible',
      modelId: 'llama-3.1-8b',
    })
    renderHook(() => useOnboardingLanding())

    focus()

    expect(toasts.success).toHaveBeenCalledWith(
      'OpenAI-compatible connected. Default model: llama-3.1-8b. Change anytime in Settings.',
    )
  })

  it('takes a story-list landing and neither pushes nor toasts', () => {
    setPendingLanding({ kind: 'story-list' })
    renderHook(() => useOnboardingLanding())

    focus()

    expect(nav.router.push).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
    expect(takePendingLanding()).toBeNull()
  })

  it('does nothing on a focus with no landing pending', () => {
    renderHook(() => useOnboardingLanding())

    focus()

    expect(nav.router.push).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
  })

  // Strict mode mounts, cleans up and re-runs the effect; the second run reads null, so the
  // first run's push must not be one the cleanup cancels.
  it('pushes once when strict mode runs the mount effect twice', async () => {
    const href = settingsTabHref('profiles')
    setPendingLanding({ kind: 'settings', href })
    nav.runOnMount = true

    renderHook(() => useOnboardingLanding(), { reactStrictMode: true })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(nav.router.push).toHaveBeenCalledTimes(1)
    expect(nav.router.push).toHaveBeenCalledWith(href)
  })

  it('leaves the landing pending until the list is focused', () => {
    const href = settingsTabHref('profiles')
    setPendingLanding({ kind: 'settings', href })
    renderHook(() => useOnboardingLanding())

    expect(nav.router.push).not.toHaveBeenCalled()
    expect(takePendingLanding()).toEqual({ kind: 'settings', href })
  })
})
