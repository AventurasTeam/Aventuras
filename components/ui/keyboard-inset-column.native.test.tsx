// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { KeyboardInsetColumn } from './keyboard-inset-column.native'

// The library's `height` runs negative while the keyboard is up.
const controller = vi.hoisted(() => ({ height: 0, claimResizeMode: vi.fn() }))

// Stubbed: each ships native code the unit bundler can't load. The claiming hooks record a claim of
// the window's resize mode, which the root owns.
vi.mock('react-native-keyboard-controller', () => {
  const reanimated = { height: { get: () => controller.height }, progress: { get: () => 0 } }
  return {
    useKeyboardContext: () => ({ reanimated }),
    useResizeMode: controller.claimResizeMode,
    useReanimatedKeyboardAnimation: () => {
      controller.claimResizeMode()
      return reanimated
    },
  }
})
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native')
  return { default: { View }, useAnimatedStyle: (style: () => object) => style() }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}))

function column() {
  return render(
    <KeyboardInsetColumn>
      <View testID="content" />
    </KeyboardInsetColumn>,
  )
}

// The column's own padded view, two levels above its children.
const room = () => screen.getByTestId('content').parentElement?.parentElement?.style.paddingBottom

beforeEach(() => {
  controller.height = 0
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('the native keyboard inset column', () => {
  it("reserves the keyboard's height less the bottom inset the shell already pads", () => {
    controller.height = -300

    column()

    expect(room()).toBe('276px')
  })

  it('reserves nothing while the keyboard is down', () => {
    column()

    expect(room()).toBe('0px')
  })

  it("leaves the window's resize mode to the root's claim", () => {
    column()

    expect(controller.claimResizeMode).not.toHaveBeenCalled()
  })
})
