// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AlertDialog, AlertDialogContent, AlertDialogFooter } from './alert-dialog'
import { Dialog, DialogContent } from './dialog'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

// The library's `height` runs negative while the keyboard is up.
const controller = vi.hoisted(() => ({ height: 0 }))

// Stands in for an rn-primitives dialog primitive, whose native build this project can't load: the
// Portal renders in place while open, and Content is the panel.
const primitiveStub = vi.hoisted(() => async () => {
  const { createContext, createElement, Fragment, useContext } = await import('react')
  const { View } = await import('react-native')
  type Props = { open?: boolean; children?: ReactNode }
  const RootContext = createContext({ open: false })
  const part = ({ children }: Props) => createElement(Fragment, null, children)
  return {
    Root: ({ open = false, children }: Props) =>
      createElement(RootContext.Provider, { value: { open } }, children),
    useRootContext: () => useContext(RootContext),
    Portal: ({ children }: Props) => (useContext(RootContext).open ? part({ children }) : null),
    Overlay: part,
    Content: ({ children }: Props) => createElement(View, { testID: 'panel' }, children),
    Trigger: part,
    Close: part,
    Title: part,
    Description: part,
    Action: part,
    Cancel: part,
  }
})

vi.mock('@rn-primitives/dialog', () => primitiveStub())
vi.mock('@rn-primitives/alert-dialog', () => primitiveStub())
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
  }
})
// Metro resolves the frame's native variant on a phone; this project resolves the web one.
vi.mock('@/components/ui/dialog-keyboard-frame', () => import('./dialog-keyboard-frame.native'))
vi.mock('react-native-keyboard-controller', () => ({
  useKeyboardContext: () => ({
    reanimated: { height: { get: () => controller.height }, progress: { get: () => 0 } },
  }),
}))
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native')
  const animation = { duration: () => animation, delay: () => animation }
  return {
    default: { View },
    useAnimatedStyle: (style: () => object) => style(),
    FadeIn: animation,
    FadeOut: animation,
  }
})
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load, and nothing here is
// about their output.
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('lucide-react-native', () => ({ X: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/scrim', () => ({ useScrimClass: () => '' }))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/ui/spinner', () => ({ Spinner: null }))
vi.mock('@/lib/stores', () => ({ useRegisteredOverlay: () => {} }))

const CONTENTS = [
  [
    'Dialog',
    () => (
      <Dialog open>
        <DialogContent />
      </Dialog>
    ),
  ],
  [
    'AlertDialog',
    // A held-open root answers through onOpenChange (alert-dialog-cancel-enforcement.test.ts).
    () => (
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogContent />
      </AlertDialog>
    ),
  ],
] as const

// The nearest ancestor that pads its bottom: the room the frame keeps for the keyboard.
function roomBelow(element: HTMLElement): string | undefined {
  for (let node = element.parentElement; node != null; node = node.parentElement) {
    if (node.style.paddingBottom !== '') return node.style.paddingBottom
  }
  return undefined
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

describe.each(CONTENTS)('a native %s', (_name, openDialog) => {
  it("sits its panel above the keyboard's height", () => {
    controller.height = -300

    render(openDialog())

    expect(roomBelow(screen.getByTestId('panel'))).toBe('300px')
  })

  it('closes a keyboard a field beneath it holds as it opens', () => {
    render(openDialog())

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })
})

describe("a native AlertDialog's actions row", () => {
  it('pins a footer a Fast Refresh re-created, by the slot it carries', () => {
    function RefreshedFooter() {
      return <View testID="footer" />
    }
    RefreshedFooter.slot = AlertDialogFooter.slot

    render(
      <AlertDialog open onOpenChange={() => {}}>
        <AlertDialogContent>
          <View testID="body" />
          <RefreshedFooter />
        </AlertDialogContent>
      </AlertDialog>,
    )

    const panel = screen.getByTestId('panel')
    expect(screen.getByTestId('footer').parentElement).toBe(panel)
    expect(screen.getByTestId('body').parentElement).not.toBe(panel)
  })
})
