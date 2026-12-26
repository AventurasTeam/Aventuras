// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { diagnosticsHubStore } from '@/lib/stores'

import { pushRun, stepBack } from './turns-slot'
import { useClearPush } from './use-clear-push'
import { stubNavigation } from '../stories/stub-navigation'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const tier = vi.hoisted(() => ({ current: 'phone' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.current }))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

beforeEach(() => {
  tier.current = 'phone'
  diagnosticsHubStore.setSlot('turns', (current) => pushRun(current, 'act_pass'))
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
})

function renderClearPush(dangling: boolean, focused = true) {
  const navigation = stubNavigation(focused)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      {children}
    </NavigationContext.Provider>
  )
  const { rerender } = renderHook((props: { dangling: boolean }) => useClearPush(props.dangling), {
    wrapper,
    initialProps: { dangling },
  })
  return {
    focus: () => act(() => navigation.emit('focus')),
    setDangling: (next: boolean) => rerender({ dangling: next }),
  }
}

const slot = () => diagnosticsHubStore.getHub().slots.turns
const STEPPED_BACK = { detailPushed: false, selection: { kind: 'run', actionId: 'act_pass' } }

describe('useClearPush', () => {
  it('keeps the push on phone while the detail has something to show', () => {
    renderClearPush(false)
    expect(slot().detailPushed).toBe(true)
  })

  it('clears it once the tier leaves phone, and keeps the selection', () => {
    const { setDangling } = renderClearPush(false)
    tier.current = 'tablet'
    setDangling(false)
    expect(slot()).toMatchObject(STEPPED_BACK)
  })

  it('clears a push left from a phone session as the two-pane form mounts', () => {
    tier.current = 'desktop'
    renderClearPush(false)
    expect(slot()).toMatchObject(STEPPED_BACK)
  })

  it('is no press: the aged-out note stands once its push is cleared', () => {
    diagnosticsHubStore.setSlot('turns', (current) => ({
      ...current,
      selection: null,
      agedOutNote: true,
    }))
    tier.current = 'tablet'
    renderClearPush(false)
    expect(slot()).toMatchObject({ detailPushed: false, agedOutNote: true })
  })

  it('clears it on phone once it dangles, and keeps the selection', () => {
    const { setDangling } = renderClearPush(false)
    setDangling(true)
    expect(slot()).toMatchObject(STEPPED_BACK)
  })

  it('leaves the push to the hub on top while this one is covered, and clears it on focus', () => {
    const { focus } = renderClearPush(true, false)
    expect(slot().detailPushed).toBe(true)
    focus()
    expect(slot()).toMatchObject(STEPPED_BACK)
  })

  it('keeps the push on focus once it no longer dangles', () => {
    const { focus, setDangling } = renderClearPush(true, false)
    setDangling(false)
    focus()
    expect(slot().detailPushed).toBe(true)
  })

  it('writes nothing while nothing is pushed', () => {
    diagnosticsHubStore.setSlot('turns', stepBack)
    const before = slot()
    renderClearPush(true)
    expect(slot()).toBe(before)
  })
})
