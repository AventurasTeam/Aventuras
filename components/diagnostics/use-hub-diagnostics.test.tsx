// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  turnCaptureSink,
} from '@/lib/diagnostics'

import { stubNavigation } from './stories/stub-navigation'
import { useHubDiagnostics } from './use-hub-diagnostics'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

beforeEach(() => configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false }))

afterEach(() => {
  cleanup()
  clearBuffers()
  __resetDiagnosticsGate()
})

function renderRunIds() {
  const navigation = stubNavigation(true)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
      {children}
    </NavigationContext.Provider>
  )
  let renders = 0
  const select = vi.fn((captures: readonly { actionId: string }[]) => captures)
  const { result } = renderHook(
    () => {
      renders += 1
      return useHubDiagnostics((state) => select(state.turnCaptures)).map((run) => run.actionId)
    },
    { wrapper },
  )
  return {
    ids: () => result.current,
    renders: () => renders,
    select,
    cover: () => act(() => navigation.emit('blur')),
    uncover: () => act(() => navigation.emit('focus')),
  }
}

const begin = (actionId: string) =>
  act(() => turnCaptureSink.beginTurn({ actionId, kind: 'per-turn', branchId: 'br_main' }))

describe('useHubDiagnostics', () => {
  it('follows the store while the hub is on top', () => {
    const hub = renderRunIds()
    begin('act_1')
    expect(hub.ids()).toEqual(['act_1'])
  })

  it('hears nothing while another screen covers the hub, and catches up once it shows', () => {
    const hub = renderRunIds()
    begin('act_1')
    hub.cover()
    const renders = hub.renders()
    hub.select.mockClear()

    begin('act_2')
    begin('act_3')
    expect(hub.select).not.toHaveBeenCalled()
    expect(hub.renders()).toBe(renders)

    hub.uncover()
    expect(hub.ids()).toEqual(['act_1', 'act_2', 'act_3'])
  })
})
