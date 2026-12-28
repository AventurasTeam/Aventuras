// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from './stories/stub-navigation'
import { useReleaseOnLeave } from './use-release-on-leave'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Value = { readonly id: string }
type Props = { held: Value | null; release: (held: Value) => void }

const HELD: Value = { id: 'held' }

function renderHeld({
  held = HELD,
  navigation = stubNavigation(true),
}: { held?: Value | null; navigation?: ReturnType<typeof stubNavigation> } = {}) {
  const release = vi.fn<(held: Value) => void>()
  const view = renderHook((props: Props) => useReleaseOnLeave(props.held, props.release), {
    initialProps: { held, release },
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        {children}
      </NavigationContext.Provider>
    ),
  })
  return {
    ...view,
    release,
    cover: () => act(() => navigation.emit('blur')),
    show: () => act(() => navigation.emit('focus')),
    // With no story picked, the shell swaps a covered hub's body for its prompt.
    coverAndLeave: () =>
      act(() => {
        navigation.emit('blur')
        view.unmount()
      }),
  }
}

afterEach(() => {
  cleanup()
})

describe('useReleaseOnLeave', () => {
  it('releases what it holds as its owner unmounts, and nothing before', () => {
    const { release, unmount } = renderHeld()
    expect(release).not.toHaveBeenCalled()
    unmount()
    expect(release.mock.calls).toEqual([[HELD]])
  })

  it('releases with no navigator, as a story renders it', () => {
    const release = vi.fn<(held: Value) => void>()
    const { unmount } = renderHook(() => useReleaseOnLeave(HELD, release))
    unmount()
    expect(release.mock.calls).toEqual([[HELD]])
  })

  it('releases nothing when it holds nothing', () => {
    const { release, unmount } = renderHeld({ held: null })
    unmount()
    expect(release).not.toHaveBeenCalled()
  })

  it('releases the last value it was given, or none once that was taken back', () => {
    const next: Value = { id: 'next' }
    const replaced = renderHeld()
    replaced.rerender({ held: next, release: replaced.release })
    replaced.unmount()
    expect(replaced.release.mock.calls).toEqual([[next]])

    const taken = renderHeld()
    taken.rerender({ held: null, release: taken.release })
    taken.unmount()
    expect(taken.release).not.toHaveBeenCalled()
  })

  it('releases through the last function it was given', () => {
    const { release, rerender, unmount } = renderHeld()
    const latest = vi.fn<(held: Value) => void>()
    rerender({ held: HELD, release: latest })
    unmount()
    expect(release).not.toHaveBeenCalled()
    expect(latest.mock.calls).toEqual([[HELD]])
  })

  it('releases nothing once another screen covers its route', () => {
    const { release, cover, unmount } = renderHeld()
    cover()
    unmount()
    expect(release).not.toHaveBeenCalled()
  })

  it('releases nothing when the cover itself takes the owner away', () => {
    const { release, coverAndLeave } = renderHeld()
    coverAndLeave()
    expect(release).not.toHaveBeenCalled()
  })

  it('holds the same value again once the cover goes', () => {
    const { release, cover, show, unmount } = renderHeld()
    cover()
    show()
    unmount()
    expect(release.mock.calls).toEqual([[HELD]])
  })

  it('holds nothing for a route that was never focused', () => {
    const { release, unmount } = renderHeld({ navigation: stubNavigation(false) })
    unmount()
    expect(release).not.toHaveBeenCalled()
  })

  it('takes its value as a route that mounted under another gains the focus', () => {
    const { release, show, unmount } = renderHeld({ navigation: stubNavigation(false) })
    show()
    unmount()
    expect(release.mock.calls).toEqual([[HELD]])
  })
})
