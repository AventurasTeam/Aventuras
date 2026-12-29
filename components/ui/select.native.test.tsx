// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'

import { Select, SelectPrimitive } from './select'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

const layout = vi.hoisted(() => ({ tier: 'phone' as Tier }))

vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))

// rn-primitives' Root keeps `open` in its own state; the stub's Root reads it from here.
const root = vi.hoisted(() => ({ open: false }))
// The host the stub's Portal was last asked to render into.
const portal = vi.hoisted(() => ({ hostName: undefined as string | undefined }))
// What the closed control was last drawn with.
const drawn = vi.hoisted(() => ({ root: undefined as Record<string, unknown> | undefined }))

// Stands in for rn-primitives' select, whose native build this project can't load: the Portal
// renders in place while open, and Overlay and Content keep their style.
vi.mock('@rn-primitives/select', async () => {
  const { createContext, createElement, Fragment, useContext } = await import('react')
  const { View } = await import('react-native')
  type Props = { style?: object; hostName?: string; children?: ReactNode }
  const RootContext = createContext({ open: false, onOpenChange: (_open: boolean) => {} })
  const part = ({ children }: Props) => createElement(Fragment, null, children)
  return {
    Root: ({ children, ...props }: Props) => {
      drawn.root = props
      return createElement(
        RootContext.Provider,
        { value: { open: root.open, onOpenChange: () => {} } },
        children,
      )
    },
    useRootContext: () => useContext(RootContext),
    Portal: ({ hostName, children }: Props) => {
      portal.hostName = hostName
      return useContext(RootContext).open ? part({ children }) : null
    },
    Trigger: part,
    Overlay: ({ style, children }: Props) => createElement(View, { style }, children),
    Content: ({ style, children }: Props) => createElement(View, { style }, children),
    Viewport: part,
    Group: part,
    ItemText: part,
    ItemIndicator: part,
  }
})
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
    // RN Web drops className before the DOM.
    Text: ({ className, children }: { className?: string; children?: ReactNode }) => (
      <span className={className}>{children}</span>
    ),
  }
})
vi.mock('@gorhom/bottom-sheet', async () => {
  const { createElement, Fragment } = await import('react')
  const part = ({ children }: { children?: ReactNode }) => createElement(Fragment, null, children)
  return { default: part, BottomSheetScrollView: part }
})
vi.mock('react-native-gesture-handler', async () => {
  const { ScrollView } = await import('react-native')
  return { ScrollView }
})
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native')
  return { default: { View }, FadeIn: {}, FadeOut: {} }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load, and nothing here is
// about their output.
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('lucide-react-native', () => ({
  Check: null,
  ChevronDown: null,
  ChevronDownIcon: null,
  ChevronUpIcon: null,
}))
vi.mock('@rn-primitives/radio-group', () => ({}))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/sheet', () => ({
  QuietSheetBackground: null,
  QuietSheetHandle: null,
  useSheetDismissal: () => ({}),
}))
vi.mock('@/lib/stores', () => ({ useRegisteredOverlay: () => {} }))
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: { colors: {} } }) }))

function select(open: boolean, portalHost?: string) {
  root.open = open
  return (
    <SelectPrimitive.Root>
      <SelectPrimitive.Content portalHost={portalHost}>
        <View testID="options" />
      </SelectPrimitive.Content>
    </SelectPrimitive.Root>
  )
}

// The outermost ancestor that sets a stacking order: the layer the root portal host stacks among
// the Dialog's overlay and the Toaster.
function layerOf(element: HTMLElement): string | undefined {
  let layer: string | undefined
  for (let node = element.parentElement; node != null; node = node.parentElement) {
    if (node.style.zIndex !== '') layer = node.style.zIndex
  }
  return layer
}

beforeEach(() => {
  layout.tier = 'phone'
  portal.hostName = undefined
  drawn.root = undefined
  root.open = false
  keyboard.dismissKeyboard.mockResolvedValue(undefined)
  keyboard.isKeyboardVisible.mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("a native phone Select's sheet, opening over a soft keyboard", () => {
  it('closes the keyboard as it opens', () => {
    const { rerender } = render(select(false))

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()

    rerender(select(true))

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('closes it once per open, however often the sheet renders', () => {
    const { rerender } = render(select(true))

    rerender(select(true))

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(1)
  })

  it('closes it again on the next open', () => {
    const { rerender } = render(select(true))

    rerender(select(false))
    rerender(select(true))

    expect(keyboard.dismissKeyboard).toHaveBeenCalledTimes(2)
  })

  it('does nothing when no keyboard is up', () => {
    keyboard.isKeyboardVisible.mockReturnValue(false)

    render(select(true))

    expect(keyboard.dismissKeyboard).not.toHaveBeenCalled()
  })
})

describe.each<Tier>(['phone', 'tablet'])("a native %s Select's layer", (tier) => {
  it("stacks over a Dialog's overlay (50) and under the Toaster (100)", () => {
    layout.tier = tier

    render(select(true))

    expect(layerOf(screen.getByTestId('options'))).toBe('60')
  })
})

describe.each<Tier>(['phone', 'tablet'])("a native %s Select's portal", (tier) => {
  it('renders into the host its content names', () => {
    layout.tier = tier

    render(select(true, 'above-sheets'))

    expect(portal.hostName).toBe('above-sheets')
  })
})

describe("a native dropdown trigger's width", () => {
  // jsdom lays nothing out. Yoga counts a `flex-1` value as 0 wide while it sizes its trigger, so
  // a trigger nothing stretches collapses to its padding and caret.
  it("counts its value's text, up to the line it sits on", () => {
    render(
      <Select
        mode="dropdown"
        placeholder="Pick a branch"
        value={undefined}
        options={[{ value: 'main', label: 'main' }]}
        onValueChange={() => {}}
      />,
    )

    const value = screen.getByText('Pick a branch').className.split(' ')
    expect(value).toContain('flex-auto')
    expect(value).not.toContain('flex-1')
    expect(String(drawn.root?.className).split(' ')).toContain('max-w-full')
  })
})
