// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ComponentProps, ComponentType, ReactNode } from 'react'
import { View, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'
import type { DensityValue } from '@/lib/density'

import { Select, SelectPrimitive } from './select'

const keyboard = vi.hoisted(() => ({
  isKeyboardVisible: vi.fn<() => boolean>(),
  dismissKeyboard: vi.fn<() => Promise<void>>(),
}))

vi.mock('@/lib/keyboard', () => keyboard)

const layout = vi.hoisted(() => ({ tier: 'phone' as Tier, density: 'regular' as DensityValue }))

vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: layout.density }) }))

// rn-primitives' Root keeps `open` in its own state; the stub's Root reads it from here.
const root = vi.hoisted(() => ({ open: false }))
// The host the stub's Portal was last asked to render into.
const portal = vi.hoisted(() => ({ hostName: undefined as string | undefined }))
// What the closed control's boxes were last drawn with.
type Drawn = Record<string, unknown>
const drawn = vi.hoisted(() => ({
  root: undefined as Drawn | undefined,
  trigger: undefined as Drawn | undefined,
  sheet: undefined as Drawn | undefined,
  group: undefined as Drawn | undefined,
  cells: [] as Drawn[],
}))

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
    Trigger: ({ children, ...props }: Props) => {
      drawn.trigger = props
      return part({ children })
    },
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
  const rn = await importOriginal<{ Platform: object; View: ComponentType<object> }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
    useWindowDimensions: () => ({ width: 360, height: 800 }),
    // RN Web drops className before the DOM.
    View: ({ className, ...props }: { className?: string }) => (
      <rn.View {...props} {...{ dataSet: { classes: className } }} />
    ),
    Text: ({ className, children }: { className?: string; children?: ReactNode }) => (
      <span className={className}>{children}</span>
    ),
  }
})
vi.mock('@gorhom/bottom-sheet', () => ({
  default: ({ children, ...props }: { children?: ReactNode }) => {
    drawn.sheet = props
    return children
  },
  BottomSheetScrollView: ({
    children,
    stickyHeaderIndices,
  }: {
    children?: ReactNode
    stickyHeaderIndices?: number[]
  }) => (
    <div data-testid="sheet-scroll" data-sticky={stickyHeaderIndices?.join()}>
      {children}
    </div>
  ),
}))
vi.mock('react-native-gesture-handler', async () => {
  const { ScrollView } = await import('react-native')
  return { ScrollView }
})
vi.mock('react-native-reanimated', async () => {
  const { View } = await import('react-native')
  return { default: { View }, FadeIn: {}, FadeOut: {} }
})
const insets = vi.hoisted(() => ({ top: 0, right: 0, bottom: 0, left: 0 }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => insets }))
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load, and nothing here is
// about their output.
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('lucide-react-native', () => ({
  Check: null,
  ChevronDown: null,
  ChevronDownIcon: null,
  ChevronUpIcon: null,
}))
vi.mock('@rn-primitives/radio-group', async () => {
  const { createElement, Fragment } = await import('react')
  type Props = { children?: ReactNode }
  const part = ({ children }: Props) => createElement(Fragment, null, children)
  return {
    Root: ({ children, ...props }: Props) => {
      drawn.group = props
      return part({ children })
    },
    Item: ({ children, ...props }: Props) => {
      drawn.cells.push(props)
      return part({ children })
    },
    Indicator: part,
  }
})
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/sheet', () => ({
  QuietSheetBackground: null,
  QuietSheetHandle: null,
  useSheetDismissal: () => ({}),
}))
vi.mock('@/lib/stores', () => ({ useRegisteredOverlay: () => {} }))
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: { colors: {} } }) }))

function select(open: boolean, portalHost?: string, label?: string) {
  root.open = open
  return (
    <SelectPrimitive.Root>
      <SelectPrimitive.Content portalHost={portalHost} label={label}>
        <View testID="options" />
      </SelectPrimitive.Content>
    </SelectPrimitive.Root>
  )
}

const classesOf = (box: Drawn | undefined) => String(box?.className).split(' ')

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
  layout.density = 'regular'
  portal.hostName = undefined
  drawn.root = undefined
  drawn.trigger = undefined
  drawn.sheet = undefined
  insets.bottom = 0
  drawn.group = undefined
  drawn.cells = []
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

describe("a native phone Select's sheet height", () => {
  const scroll = () => screen.getByTestId('sheet-scroll')

  it("is its content's, up to 60% of the window", () => {
    render(select(true))

    expect(drawn.sheet?.enableDynamicSizing).toBe(true)
    expect(drawn.sheet?.snapPoints).toBeUndefined()
    expect(drawn.sheet?.maxDynamicContentSize).toBe(480)
  })

  // gorhom measures the scroll view's content and nothing round it: whatever sits outside comes
  // off the last row.
  it('counts the heading and the room above the nav bar, both inside the scroll', () => {
    insets.bottom = 24

    render(select(true, undefined, 'Category'))

    const heading = within(scroll()).getByText('Category')
    const rows = within(scroll()).getByTestId('options')
    const paddings: string[] = []
    for (let node = rows.parentElement; node !== scroll(); node = node!.parentElement)
      paddings.push(node!.style.paddingBottom)
    expect(paddings.filter((padding) => padding !== '')).toEqual(['40px'])

    // Past the cap the rows scroll under it, so it is a direct child, and the first.
    expect(scroll().firstElementChild?.contains(heading)).toBe(true)
    expect(scroll().firstElementChild?.contains(rows)).toBe(false)
    expect(scroll().dataset.sticky).toBe('0')
  })

  it("hides the rows under the heading, on the sheet's own colour", () => {
    render(select(true, undefined, 'Category'))

    const heading = scroll().firstElementChild as HTMLElement
    expect(heading.dataset.classes?.split(' ')).toContain('bg-bg-overlay')
  })

  // The sheet's border is the background's, drawn under the content; the heading paints a fill.
  it('leaves the sheet its side border beside the heading', () => {
    render(select(true, undefined, 'Category'))

    const border = (drawn.sheet?.backgroundStyle as ViewStyle).borderWidth
    const { marginLeft, marginRight } = getComputedStyle(scroll().firstElementChild!)
    expect(border).toBeGreaterThan(0)
    expect([marginLeft, marginRight]).toEqual([`${border}px`, `${border}px`])
  })

  it('pins nothing with no heading', () => {
    render(select(true))

    expect(scroll().dataset.sticky).toBeUndefined()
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
    expect(classesOf(drawn.root)).toContain('max-w-full')
  })
})

describe("a native phone Select's touch floor", () => {
  const options = ['one', 'two', 'three'].map((value) => ({ value, label: value }))
  const draw = (props: Partial<ComponentProps<typeof Select>>) =>
    render(<Select options={options} value="one" onValueChange={() => {}} {...props} />)
  const heightsOf = (box: Drawn | undefined) =>
    classesOf(box).filter((name) => /^(min-|max-)?h-/.test(name))

  // 32, 36 and 40 px high: each slop makes 44 or more.
  it.each([
    ['compact', 6],
    ['regular', 4],
    ['comfortable', 4],
  ] as const)('is hit slop at xs, %s density', (density, slop) => {
    layout.density = density
    draw({ mode: 'dropdown', size: 'xs' })

    expect(drawn.trigger?.hitSlop).toEqual({ top: slop, bottom: slop, left: 4, right: 4 })
    expect(heightsOf(drawn.trigger)).toEqual(['h-control-xs'])

    draw({ mode: 'segment', size: 'xs' })

    // The group hides its overflow, so it takes the slop its cells need outside it, and theirs
    // crosses its border. They touch: slop between two would hand the edge of one to the next.
    expect(drawn.group?.hitSlop).toEqual({ top: slop, bottom: slop, left: 4, right: 4 })
    expect(drawn.cells.map((cell) => cell.hitSlop)).toEqual([
      { top: slop + 1, bottom: slop + 1, left: 4, right: 0 },
      { top: slop + 1, bottom: slop + 1, left: 0, right: 0 },
      { top: slop + 1, bottom: slop + 1, left: 0, right: 4 },
    ])
    for (const cell of drawn.cells) expect(heightsOf(cell)).toEqual([])
  })

  // Yoga sizes a trigger's parent by the trigger's height and leaves a larger min-height out, so
  // the next control covers what is over, or a scroller cuts it.
  it.each([
    ['sm', 'compact', 'h-touch'],
    ['sm', 'regular', 'h-touch'],
    ['sm', 'comfortable', 'h-touch'],
    ['md', 'compact', 'h-touch'],
    ['md', 'regular', 'h-control-md'],
    ['md', 'comfortable', 'h-control-md'],
  ] as const)('is the one height of a %s trigger, %s density', (size, density, height) => {
    layout.density = density
    draw({ mode: 'dropdown', size })

    expect(heightsOf(drawn.trigger)).toEqual([height])
    expect(drawn.trigger?.hitSlop).toBeUndefined()
  })

  // These set no height of their own, so a parent counts their min-height.
  const floored = [
    ["a segment's cells", { mode: 'segment' }],
    ['radio rows', { mode: 'radio' }],
  ] as const

  it.each(floored)('is a min-height for %s', (_name, props) => {
    draw(props)

    expect(drawn.cells).toHaveLength(3)
    for (const cell of drawn.cells) {
      expect(heightsOf(cell)).toEqual(['min-h-touch'])
      expect(cell.hitSlop).toBeUndefined()
    }
  })

  it.each([
    ['sm', 'h-control-sm'],
    ['md', 'h-control-md'],
  ] as const)("is no part of a %s trigger's height on a tablet", (size, height) => {
    layout.tier = 'tablet'
    layout.density = 'compact'
    draw({ mode: 'dropdown', size })

    expect(heightsOf(drawn.trigger)).toEqual([height])
  })

  it.each(floored)('leaves %s to the density on a tablet', (_name, props) => {
    layout.tier = 'tablet'
    draw(props)

    expect(drawn.cells).toHaveLength(3)
    for (const cell of drawn.cells) expect(heightsOf(cell)).toEqual([])
  })
})

describe('a native segment cell with a description', () => {
  // A label of its own would be all TalkBack and VoiceOver read of the cell.
  it('is named by both its lines', () => {
    render(
      <Select
        mode="segment"
        options={[
          { value: 'brief', label: 'Brief', description: 'A few lines.' },
          { value: 'long', label: 'Long', description: 'As much as it takes.' },
        ]}
        value="brief"
        onValueChange={() => {}}
      />,
    )

    expect(drawn.cells.map((cell) => cell['aria-label'] ?? cell.accessibilityLabel)).toEqual([
      undefined,
      undefined,
    ])
    for (const line of ['Brief', 'A few lines.', 'Long', 'As much as it takes.'])
      expect(screen.getByText(line)).toBeTruthy()
  })
})
