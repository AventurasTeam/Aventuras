// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DensityProvider } from '@/lib/density'

import { DialogKeyboardFrame } from './dialog-keyboard-frame.native'
import { Input } from './input'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

// The library's `height` runs negative while the keyboard is up.
const controller = vi.hoisted(() => ({ height: 0, claimResizeMode: vi.fn() }))

// Stubbed: both ship native code the unit bundler can't load. The claiming hooks record a claim of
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

function frame(children?: ReactNode) {
  return (
    <DensityProvider>
      <DialogKeyboardFrame>{children}</DialogKeyboardFrame>
    </DensityProvider>
  )
}

// Mounting the frame is opening the dialog: its Portal renders nothing while closed.
function open(children?: ReactNode) {
  return render(frame(children))
}

beforeEach(() => {
  controller.height = 0
  keyboard.dismissKeyboard.mockResolvedValue(undefined)
  keyboard.isKeyboardVisible.mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('the native dialog keyboard frame, opening over a soft keyboard', () => {
  it('closes the keyboard when no field of the dialog claims it', () => {
    open(<Input aria-label="Name" />)

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('closes it once per open, however often the dialog renders', () => {
    const { rerender } = open(<Input aria-label="Name" />)

    rerender(frame(<Input aria-label="Name" />))
    rerender(frame(<Input aria-label="Name" />))

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('leaves the keyboard to an autofocused field inside it', () => {
    open(<Input aria-label="Name" autoFocus />)

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()
  })
})

describe("the native dialog keyboard frame's room for the keyboard", () => {
  it("reserves the keyboard's height below the panel", () => {
    controller.height = -300

    open(<View testID="panel" />)

    expect(screen.getByTestId('panel').parentElement?.style.paddingBottom).toBe('300px')
  })

  it("leaves the window's resize mode to the root's claim", () => {
    open(<View testID="panel" />)

    expect(controller.claimResizeMode).not.toHaveBeenCalled()
  })
})
