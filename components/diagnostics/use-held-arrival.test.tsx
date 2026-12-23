// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { DbCtx } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { diagnosticsHubStore, type HubTabId } from '@/lib/stores'

import { useHeldArrival } from './use-held-arrival'

// Stubbed at the module boundary, as hooks/use-is-route-focused.test.tsx does: the real package
// reaches react-native's Flow source. Each hub gets a navigation of its own through this context.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type Listener = () => void
type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

// Only the slice useIsRouteFocused reads; cast at the Provider, which wants a full NavigationProp.
function stubNavigation(initiallyFocused: boolean) {
  const listeners = new Map<string, Set<Listener>>()
  let focused = initiallyFocused
  return {
    isFocused: () => focused,
    addListener: (event: string, cb: Listener) => {
      const set = listeners.get(event) ?? new Set<Listener>()
      set.add(cb)
      listeners.set(event, set)
      return () => {
        set.delete(cb)
      }
    },
    setFocused(next: boolean) {
      focused = next
      act(() => listeners.get(next ? 'focus' : 'blur')?.forEach((cb) => cb()))
    },
  }
}

type StubNavigation = ReturnType<typeof stubNavigation>

function Reader({ tab, testId }: { tab: HubTabId; testId: string }) {
  const arrival = useHeldArrival(tab)
  return <output data-testid={testId}>{arrival === null ? 'none' : JSON.stringify(arrival)}</output>
}

function Hub({
  navigation,
  tab,
  testId,
}: {
  navigation?: StubNavigation
  tab: HubTabId
  testId: string
}) {
  if (navigation === undefined) return <Reader tab={tab} testId={testId} />
  return (
    <NavigationContext.Provider value={navigation as unknown as NavigationValue}>
      <Reader tab={tab} testId={testId} />
    </NavigationContext.Provider>
  )
}

const DELTA_ARRIVAL = { tab: 'deltas', actionId: 'act_delta_1' } as const

let db: DbCtx['db']

beforeAll(async () => {
  db = (await createTestDb()).db
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
})

async function holdDeltaArrival() {
  await act(() => diagnosticsHubStore.arrive(DELTA_ARRIVAL, db))
}

function heldIn(testId: string): unknown {
  const text = screen.getByTestId(testId).textContent ?? ''
  return text === 'none' ? null : JSON.parse(text)
}

describe('useHeldArrival', () => {
  it("gives the focused hub the tab's held arrival and the covered hub none", async () => {
    render(
      <>
        <Hub navigation={stubNavigation(true)} tab="deltas" testId="upper" />
        <Hub navigation={stubNavigation(false)} tab="deltas" testId="lower" />
      </>,
    )
    await holdDeltaArrival()
    expect(heldIn('upper')).toEqual(DELTA_ARRIVAL)
    expect(heldIn('lower')).toBeNull()
  })

  it('moves the arrival with the focus', async () => {
    const upper = stubNavigation(true)
    const lower = stubNavigation(false)
    render(
      <>
        <Hub navigation={upper} tab="deltas" testId="upper" />
        <Hub navigation={lower} tab="deltas" testId="lower" />
      </>,
    )
    await holdDeltaArrival()
    upper.setFocused(false)
    lower.setFocused(true)
    expect(heldIn('upper')).toBeNull()
    expect(heldIn('lower')).toEqual(DELTA_ARRIVAL)
  })

  it('gives a reader with no navigator the arrival, as a story renders it', async () => {
    render(<Hub tab="deltas" testId="story" />)
    await holdDeltaArrival()
    expect(heldIn('story')).toEqual(DELTA_ARRIVAL)
  })

  it('reads none for an arrival held for another tab', async () => {
    render(
      <>
        <Hub navigation={stubNavigation(true)} tab="turns" testId="turns" />
        <Hub navigation={stubNavigation(true)} tab="calls" testId="calls" />
      </>,
    )
    await holdDeltaArrival()
    expect(heldIn('turns')).toBeNull()
    expect(heldIn('calls')).toBeNull()
  })

  it('reads none once the arrival is consumed', async () => {
    render(<Hub navigation={stubNavigation(true)} tab="deltas" testId="hub" />)
    await holdDeltaArrival()
    expect(heldIn('hub')).toEqual(DELTA_ARRIVAL)
    act(() => diagnosticsHubStore.consumeArrival())
    expect(heldIn('hub')).toBeNull()
  })
})
