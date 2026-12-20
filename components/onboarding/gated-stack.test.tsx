// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

import { GATED_ROOT_ROUTES } from './gated-routes'
import { GatedStack } from './gated-stack'
import { __resetOnboardingSession, markOnboardingExited } from './onboarding-session'

// A screen renders only while its Protected guard holds, as expo-router leaves a failed guard's
// screens out of the navigator.
vi.mock('expo-router', async () => {
  const { createElement, Fragment } = await import('react')
  const Stack = Object.assign(
    ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children),
    {
      Protected: ({ guard, children }: { guard: boolean; children?: ReactNode }) =>
        guard ? createElement(Fragment, null, children) : null,
      Screen: ({ name }: { name: string }) => createElement('span', { 'data-route': name }),
    },
  )
  return { Stack }
})

const STAMP = 1_700_000_000_000

async function storeStamp(onboardingCompletedAt: number | null): Promise<void> {
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    onboardingCompletedAt,
  }))
  expect(result).toEqual({ status: 'ok' })
}

function declaredRoutes(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll('[data-route]'),
    (element) => element.getAttribute('data-route') ?? '',
  )
}

beforeEach(async () => {
  __resetOnboardingSession()
  appSettingsStore.__reset()
  await storeStamp(null)
})

afterEach(() => {
  cleanup()
})

describe('GatedStack', () => {
  it('declares the wizard alone while the stamp is null', () => {
    const { container } = render(<GatedStack />)
    expect(declaredRoutes(container)).toEqual(['onboarding'])
  })

  it('declares every gated route, and not the wizard, once the stamp is set', async () => {
    await storeStamp(STAMP)
    const { container } = render(<GatedStack />)
    expect(declaredRoutes(container)).toEqual([...GATED_ROOT_ROUTES])
  })

  it("flips when the exit's re-read stores the stamp", async () => {
    const { container } = render(<GatedStack />)
    await act(async () => {
      await storeStamp(STAMP)
    })
    expect(declaredRoutes(container)).toEqual([...GATED_ROOT_ROUTES])
  })

  it('flips on a committed exit whose re-read failed, with the stamp still null in the store', () => {
    const { container } = render(<GatedStack />)
    act(() => {
      markOnboardingExited()
    })
    expect(declaredRoutes(container)).toEqual([...GATED_ROOT_ROUTES])
  })
})
