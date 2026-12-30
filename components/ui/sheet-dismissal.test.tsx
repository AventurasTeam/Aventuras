// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { Platform } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '@/lib/themes'

import { useSheetDismissal, type SheetContent } from './sheet'

// Stubbed: each ships Flow, JSX or a native lookup the unit bundler can't load, and the hook
// touches none of them.
vi.mock('@gorhom/bottom-sheet', () => ({}))
vi.mock('@rn-primitives/dialog', () => ({}))
vi.mock('@rn-primitives/slot', () => ({}))
vi.mock('react-native-keyboard-controller', () => ({}))
vi.mock('react-native-reanimated', () => ({}))
vi.mock('react-native-safe-area-context', () => ({}))
vi.mock('react-native-screens', () => ({}))

// The sheet stories pin the scrim and web's drag by the handle; what native gets is pinned here.

const wrapper = ({ children }: { children: ReactNode }) => <ThemeProvider>{children}</ThemeProvider>

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useSheetDismissal', () => {
  it('turns drag-down off for a sheet that must stay open', () => {
    const { result } = renderHook(() => useSheetDismissal(false), { wrapper })
    expect(result.current.enablePanDownToClose).toBe(false)
  })

  it('turns drag-down on for a dismissible sheet', () => {
    const { result } = renderHook(() => useSheetDismissal(true), { wrapper })
    expect(result.current.enablePanDownToClose).toBe(true)
  })

  it('follows a flip while mounted', () => {
    const { result, rerender } = renderHook(
      ({ dismissible }: { dismissible: boolean }) => useSheetDismissal(dismissible),
      { wrapper, initialProps: { dismissible: true } },
    )
    rerender({ dismissible: false })
    expect(result.current.enablePanDownToClose).toBe(false)
    rerender({ dismissible: true })
    expect(result.current.enablePanDownToClose).toBe(true)
  })

  it.each([
    ['web', false],
    ['android', true],
    ['ios', true],
  ] as const)('on %s lets a drag of the content move the sheet: %s', (os, drags) => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue(os)
    const { result } = renderHook(() => useSheetDismissal(true), { wrapper })
    expect(result.current.enableContentPanningGesture).toBe(drags)
  })
})

describe('SheetContent props', () => {
  it('reject a prop only the other anchor reads, at the type level', () => {
    type Props = ComponentProps<typeof SheetContent>
    // @ts-expect-error `size` is the bottom anchor's.
    const right: Props = { anchor: 'right', size: 'tall' }
    // @ts-expect-error `portalHost` is the right anchor's.
    const bottom: Props = { anchor: 'bottom', portalHost: 'host' }
    expect([right.anchor, bottom.anchor]).toEqual(['right', 'bottom'])
  })
})
