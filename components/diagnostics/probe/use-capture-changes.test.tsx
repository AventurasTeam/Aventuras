// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { __resetCaptureChanges, capturesChanged } from '@/lib/probe'
import { diagnosticsHubStore } from '@/lib/stores'

import { useCaptureChanges } from './use-capture-changes'
import { stubNavigation } from '../stories/stub-navigation'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

afterEach(() => {
  cleanup()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
})

const signal = () => act(() => capturesChanged())
const bumpTick = () => act(() => diagnosticsHubStore.bumpFocusTick())

/** The hook under a route that another screen can cover. */
function renderUnderRoute(resting: boolean) {
  const navigation = stubNavigation(true)
  const onChange = vi.fn<() => void>()
  const { unmount } = renderHook(() => useCaptureChanges(onChange, { resting }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        {children}
      </NavigationContext.Provider>
    ),
  })
  const cover = () => act(() => navigation.emit('blur'))
  // Together, as the hub's route bumps the tick in its focus effect.
  const show = () =>
    act(() => {
      navigation.emit('focus')
      diagnosticsHubStore.bumpFocusTick()
    })
  return { onChange, cover, show, unmount }
}

describe('useCaptureChanges', () => {
  it.each([true, false])('calls back at once on each signal, resting %s', (resting) => {
    const { onChange } = renderUnderRoute(resting)

    signal()
    expect(onChange).toHaveBeenCalledTimes(1)
    signal()
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('resting, hears nothing while covered and calls once as the hub shows again', () => {
    const { onChange, cover, show } = renderUnderRoute(true)
    cover()

    signal()
    signal()
    expect(onChange).not.toHaveBeenCalled()

    show()
    expect(onChange).toHaveBeenCalledTimes(1)
    signal()
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  // Story Settings' reader: nothing bumps a tick as that screen shows again.
  it('not resting, hears the signal while covered and never the focus tick', () => {
    const { onChange, cover } = renderUnderRoute(false)
    cover()

    signal()
    expect(onChange).toHaveBeenCalledTimes(1)
    bumpTick()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('does not hear the focus tick it mounts under', () => {
    bumpTick()

    const { onChange } = renderUnderRoute(true)

    expect(onChange).not.toHaveBeenCalled()
  })

  it.each([true, false])('hears nothing once unmounted, resting %s', (resting) => {
    const { onChange, unmount } = renderUnderRoute(resting)

    unmount()
    signal()
    bumpTick()

    expect(onChange).not.toHaveBeenCalled()
  })

  // The badge in the phone Select's portal has none.
  it('works with no navigation context', () => {
    const onChange = vi.fn<() => void>()
    renderHook(() => useCaptureChanges(onChange, { resting: true }))

    signal()
    expect(onChange).toHaveBeenCalledTimes(1)
    bumpTick()
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('calls the callback of the last render', () => {
    const first = vi.fn<() => void>()
    const last = vi.fn<() => void>()
    const { rerender } = renderHook(
      ({ onChange }) => useCaptureChanges(onChange, { resting: true }),
      { initialProps: { onChange: first } },
    )

    rerender({ onChange: last })
    signal()

    expect(first).not.toHaveBeenCalled()
    expect(last).toHaveBeenCalledTimes(1)
  })
})
