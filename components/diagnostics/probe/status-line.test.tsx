// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __resetCaptureChanges, __setFailedCaptureWrites } from '@/lib/probe'

import { StatusLine } from './status-line'
import { useFailedCaptureWrites } from './use-failed-capture-writes'
import { useStorySettingsLink } from './use-story-settings-link'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return {
    NavigationContext: createContext<unknown>(undefined),
    CommonActions: {
      setParams: (params: object) => ({ type: 'SET_PARAMS', payload: { params } }),
    },
  }
})
const router = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  dismiss: vi.fn<(count?: number) => void>(),
}))
vi.mock('expo-router', () => ({ useRouter: () => router }))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/components/ui/text', () => ({
  Text: ({
    children,
    accessibilityRole,
    onPress,
  }: {
    children: ReactNode
    accessibilityRole?: string
    onPress?: () => void
  }) => (
    <span role={accessibilityRole} onClick={onPress}>
      {children}
    </span>
  ),
}))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type StackRoute = { key: string; name: string; params?: object }

const LIBRARY: StackRoute = { key: 'home', name: 'index' }
const HUB: StackRoute = { key: 'hub', name: 'diagnostics/index' }
const READER: StackRoute = {
  key: 'reader',
  name: 'reader-composer/[branchId]',
  params: { branchId: 'br_main' },
}
/** Story Settings left on its Generation tab. */
const storySettings = (storyId: string): StackRoute => ({
  key: `settings of ${storyId}`,
  name: 'story-settings/[storyId]',
  params: { storyId, tab: 'generation' },
})

const dispatch = vi.fn<(action: object) => void>()

function Line() {
  return (
    <StatusLine
      probe="off"
      totals={null}
      branchId="br_main"
      onOpenStorySettings={useStorySettingsLink('story_tower')}
    />
  )
}

/** Presses the line's link from a hub on top of `routes`. */
function pressLinkOver(...routes: StackRoute[]): void {
  // Only the slice the hook touches; cast, as the Provider wants a full NavigationProp.
  const navigation = {
    getState: () => ({ routes: [...routes, HUB], index: routes.length }),
    dispatch,
  } as unknown as NavigationValue
  render(
    <NavigationContext.Provider value={navigation}>
      <Line />
    </NavigationContext.Provider>,
  )
  fireEvent.click(screen.getByRole('link', { name: 'Story Settings · Memory' }))
}

beforeEach(() => {
  router.push.mockReset()
  router.dismiss.mockReset()
  dispatch.mockReset()
})

afterEach(() => {
  cleanup()
  __resetCaptureChanges()
})

describe("the status line's link", () => {
  it("returns to that story's Story Settings beneath the hub, on Memory", () => {
    pressLinkOver(LIBRARY, READER, storySettings('story_tower'))
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: 'SET_PARAMS',
      payload: { params: { tab: 'memory' } },
      source: 'settings of story_tower',
    })
    expect(router.dismiss).toHaveBeenCalledExactlyOnceWith(1)
    expect(router.push).not.toHaveBeenCalled()
  })

  it.each([
    ["another story's Story Settings", [LIBRARY, storySettings('story_harbor')]],
    ['no Story Settings', [LIBRARY, READER]],
  ])('pushes it over %s', (_case, routes) => {
    pressLinkOver(...routes)
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/story-settings/story_tower?tab=memory')
    expect(router.dismiss).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })
})

describe('useFailedCaptureWrites', () => {
  it("follows its own story's count", () => {
    const { result } = renderHook(() => useFailedCaptureWrites('story_tower'))
    expect(result.current).toBe(0)
    act(() => __setFailedCaptureWrites('story_tower', 3))
    expect(result.current).toBe(3)
    act(() => __setFailedCaptureWrites('story_harbor', 5))
    expect(result.current).toBe(3)
    act(() => __setFailedCaptureWrites('story_tower', 0))
    expect(result.current).toBe(0)
  })

  it('reads the new story as the id changes, and 0 with none', () => {
    act(() => __setFailedCaptureWrites('story_harbor', 5))
    const { result, rerender } = renderHook(
      ({ storyId }: { storyId: string | null }) => useFailedCaptureWrites(storyId),
      { initialProps: { storyId: 'story_tower' as string | null } },
    )
    expect(result.current).toBe(0)
    rerender({ storyId: 'story_harbor' })
    expect(result.current).toBe(5)
    rerender({ storyId: null })
    expect(result.current).toBe(0)
  })
})
