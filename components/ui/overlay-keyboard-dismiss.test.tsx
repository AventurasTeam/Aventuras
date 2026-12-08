// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DensityProvider } from '@/lib/density'

import { Input } from './input'
import { OverlayFieldClaimContext } from './overlay-field-claim'
import { useDismissKeyboardOnOpen } from './overlay-keyboard-dismiss'
import { Textarea } from './textarea'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

function Overlay({ children }: { children?: ReactNode }) {
  const claim = useDismissKeyboardOnOpen()
  return (
    <OverlayFieldClaimContext.Provider value={claim}>{children}</OverlayFieldClaimContext.Provider>
  )
}

// Mounting the overlay is opening it: the Portal renders nothing while closed.
function open(children?: ReactNode) {
  render(
    <DensityProvider>
      <Overlay>{children}</Overlay>
    </DensityProvider>,
  )
}

beforeEach(() => {
  keyboard.dismissKeyboard.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('an overlay opening over the soft keyboard', () => {
  it('closes a keyboard a field beneath it holds', () => {
    keyboard.isKeyboardVisible.mockReturnValue(true)

    open()

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('closes it over a field of its own that does not focus itself', () => {
    keyboard.isKeyboardVisible.mockReturnValue(true)

    open(<Input aria-label="Name" />)

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('does nothing when no keyboard is up', () => {
    keyboard.isKeyboardVisible.mockReturnValue(false)

    open()

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()
  })

  it.each([
    ['an Input', <Input key="input" aria-label="Name" autoFocus />],
    ['a Textarea', <Textarea key="textarea" aria-label="Notes" autoFocus />],
  ])('leaves the keyboard to %s of its own that focuses itself', (_label, field) => {
    keyboard.isKeyboardVisible.mockReturnValue(true)

    open(field)

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()
  })
})
