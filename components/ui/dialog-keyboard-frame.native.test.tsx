// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DensityProvider } from '@/lib/density'

import { DialogKeyboardFrame } from './dialog-keyboard-frame.native'
import { Input } from './input'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

// Stubbed: both ship native code the unit bundler can't load. The frame's lift reads a keyboard
// height the stub holds at zero; only its open check is under test here.
vi.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => ({ height: { get: () => 0 }, progress: { get: () => 0 } }),
}))
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native')
  return { default: { View }, useAnimatedStyle: (style: () => object) => style() }
})

// Mounting the frame is opening the dialog: its Portal renders nothing while closed.
function open(children?: ReactNode) {
  render(
    <DensityProvider>
      <DialogKeyboardFrame>{children}</DialogKeyboardFrame>
    </DensityProvider>,
  )
}

beforeEach(() => {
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

  it('leaves the keyboard to an autofocused field inside it', () => {
    open(<Input aria-label="Name" autoFocus />)

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()
  })
})
