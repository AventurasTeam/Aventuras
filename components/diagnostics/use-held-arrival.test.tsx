// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { DbCtx } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { diagnosticsHubStore, type HubTabId, type PendingArrival } from '@/lib/stores'

import { stubNavigation } from './stories/stub-navigation'
import { useHeldArrival } from './use-held-arrival'

// The real package reaches react-native's Flow source; each hub's navigation comes via context.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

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
    <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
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

function arrivalInStore(): PendingArrival {
  const { arrival } = diagnosticsHubStore.getHub()
  if (arrival === null) throw new Error('no arrival is held')
  return arrival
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
    act(() => {
      upper.emit('blur')
      lower.emit('focus')
    })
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
    act(() => diagnosticsHubStore.consumeArrival(arrivalInStore()))
    expect(heldIn('hub')).toBeNull()
  })

  it('keeps reading a newer arrival when the one before it is consumed', async () => {
    render(<Hub navigation={stubNavigation(true)} tab="deltas" testId="hub" />)
    await holdDeltaArrival()
    const older = arrivalInStore()
    const newer = { tab: 'deltas', actionId: 'act_delta_2' } as const
    await act(() => diagnosticsHubStore.arrive(newer, db))
    act(() => diagnosticsHubStore.consumeArrival(older))
    expect(heldIn('hub')).toEqual(newer)
  })
})
