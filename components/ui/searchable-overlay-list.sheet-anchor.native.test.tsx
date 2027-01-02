// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import { SearchableOverlayList, type Section } from './searchable-overlay-list'

// A stand-in for RN 0.83's VirtualizedSectionList: each section flattens to header, rows and
// footer cells, keyed by `cellKeyOf` so a test can play an RN whose key format has changed.
const list = vi.hoisted(() => ({
  cellKeyOf: (sectionKey: string, itemKey: string) => `${sectionKey}:${itemKey}`,
  layouts: new Map<string, (event: unknown) => void>(),
  scrollTo: vi.fn(),
  scrollToLocation: vi.fn(),
  onScrollToIndexFailed: null as
    | ((info: { index: number; averageItemLength: number }) => void)
    | null,
}))

const layout = vi.hoisted(() => ({ tier: 'phone' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
// A View with a testID hands its onLayout to the test, which lays cells out when it says so.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ View: ComponentType<object>; Platform: object }>()
  const { forwardRef, useLayoutEffect } = await import('react')
  const View = forwardRef<unknown, { testID?: string; onLayout?: (event: unknown) => void }>(
    function View(props, ref) {
      const { testID, onLayout } = props
      useLayoutEffect(() => {
        if (testID != null && onLayout != null) list.layouts.set(testID, onLayout)
      })
      return createElement(rn.View, { ...props, ref } as never)
    },
  )
  return {
    ...rn,
    View,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
  }
})
vi.mock('@gorhom/bottom-sheet', async () => {
  const { forwardRef, Fragment, useImperativeHandle, useLayoutEffect, useRef } =
    await import('react')
  type FakeSection = { key: string; data: { id: string }[] }
  type FakeProps = {
    sections: FakeSection[]
    keyExtractor: (item: { id: string }) => string
    renderItem: (info: { item: { id: string } }) => ReactNode
    renderSectionHeader: (info: { section: FakeSection }) => ReactNode
    CellRendererComponent: (props: Record<string, unknown>) => ReactNode
    onLayout: (event: unknown) => void
    onScrollToIndexFailed: (info: { index: number; averageItemLength: number }) => void
  }
  const BottomSheetSectionList = forwardRef<unknown, FakeProps>(function FakeList(props, ref) {
    list.onScrollToIndexFailed = props.onScrollToIndexFailed
    useImperativeHandle(ref, () => ({
      scrollToLocation: list.scrollToLocation,
      getScrollResponder: () => ({ scrollTo: list.scrollTo }),
    }))
    const laidOut = useRef(false)
    useLayoutEffect(() => {
      if (laidOut.current) return
      laidOut.current = true
      props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } } })
    })
    const Cell = props.CellRendererComponent
    const cells: ReactNode[] = []
    for (const section of props.sections) {
      const entries: [string, ReactNode][] = [
        ['header', props.renderSectionHeader({ section })],
        ...section.data.map((item): [string, ReactNode] => [
          props.keyExtractor(item),
          props.renderItem({ item }),
        ]),
        ['footer', null],
      ]
      for (const [itemKey, child] of entries) {
        const cellKey = list.cellKeyOf(section.key, itemKey)
        const index = cells.length
        cells.push(createElement(Cell, { key: cellKey, cellKey, index, testID: cellKey }, child))
      }
    }
    return createElement(Fragment, null, cells)
  })
  return {
    BottomSheetSectionList,
    SCROLLABLE_STATUS: { UNLOCKED: 'unlocked' },
    useBottomSheetInternal: () => ({ animatedScrollableStatus: { get: () => 'unlocked' } }),
  }
})
// The sheet reports its scrollable unlocked once, as it settles at its detent.
vi.mock('react-native-reanimated', async () => {
  const { useLayoutEffect, useRef } = await import('react')
  return {
    useAnimatedReaction: (prepare: () => unknown, react: (now: unknown, was: unknown) => void) => {
      const reported = useRef(false)
      useLayoutEffect(() => {
        if (reported.current) return
        reported.current = true
        react(prepare(), null)
      })
    },
  }
})
vi.mock('react-native-worklets', () => ({
  scheduleOnRN: (run: (...args: unknown[]) => void, ...args: unknown[]) => run(...args),
}))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: () => null,
  DialogContent: () => null,
  DialogTitle: () => null,
}))
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
  SheetContent: ({ children }: { children: ReactNode }) => children,
}))
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load.
vi.mock('@rn-primitives/popover', () => ({}))
vi.mock('@rn-primitives/portal', () => ({ Portal: null }))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('lucide-react-native', () => ({ Check: null, Search: null, X: null }))
vi.mock('react-native-gesture-handler', () => ({
  ScrollView: ({ children }: { children?: ReactNode }) => children,
}))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: null }))
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const SECTIONS: Section<string>[] = [
  { id: 'a', header: 'A', sticky: true, rows: [{ id: 'a1', data: 'a1' }] },
  {
    id: 'b',
    header: 'B',
    sticky: true,
    rows: [
      { id: 'b1', data: 'b1' },
      { id: 'b2', data: 'b2' },
    ],
  },
]
// Section a flattens to header, a1 and footer; b's first row follows its header.
const B_FIRST_ROW = { key: 'b:b1', index: 4 }

function Harness({ requestKey }: { requestKey?: number }) {
  return (
    <SearchableOverlayList<string>
      searchPlacement="in-overlay"
      open
      sections={SECTIONS}
      scrollRequest={requestKey == null ? undefined : { sectionId: 'b', key: requestKey }}
      onQueryChange={() => {}}
      renderRow={() => null}
      onActivate={() => {}}
      renderTrigger={() => null}
    />
  )
}

function layOut(cellKey: string) {
  const onLayout = list.layouts.get(cellKey)
  if (onLayout == null) throw new Error(`No cell ${cellKey}`)
  act(() => onLayout({ nativeEvent: { layout: { x: 0, y: 120, width: 390, height: 40 } } }))
}

function failScroll() {
  act(() => list.onScrollToIndexFailed?.({ index: B_FIRST_ROW.index, averageItemLength: 40 }))
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  list.cellKeyOf = (sectionKey, itemKey) => `${sectionKey}:${itemKey}`
  list.layouts.clear()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  layout.tier = 'phone'
  vi.clearAllMocks()
  warn.mockRestore()
})

// The sheet's border is its background's, drawn under the content, and a heading paints a fill.
describe("the phone Sheet's section headings", () => {
  const margins = (heading: Element) => {
    const { marginLeft, marginRight } = getComputedStyle(heading)
    return [marginLeft, marginRight]
  }

  it('leave the sheet its side border', () => {
    render(<Harness />)

    for (const key of ['a:header', 'b:header']) {
      const heading = document.querySelector(`[data-testid="${key}"]`)!.firstElementChild!
      // `StyleSheet.hairlineWidth`, the border the Sheet draws.
      expect(margins(heading)).toEqual(['1px', '1px'])
    }
  })

  // The inline popover's border is its own box's, so its content is inside it already.
  it('are not inset in the inline popover', () => {
    layout.tier = 'tablet'
    render(
      <SearchableOverlayList<string>
        searchPlacement="as-trigger"
        sections={SECTIONS}
        onQueryChange={() => {}}
        renderRow={() => null}
        onActivate={() => {}}
      />,
    )
    fireEvent.focus(screen.getByRole('combobox'))

    expect(margins(screen.getByText('A').parentElement!)).toEqual(['0px', '0px'])
  })
})

describe("the phone Sheet's section anchor", () => {
  it('lands by measured layout without a warning when the list keys cells as mirrored', () => {
    const { rerender } = render(<Harness />)
    for (const key of [...list.layouts.keys()]) layOut(key)
    rerender(<Harness requestKey={1} />)

    expect(list.scrollTo).toHaveBeenCalled()
    expect(list.scrollToLocation).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('does not warn on a fallback before the cells lay out', () => {
    const { rerender } = render(<Harness />)
    rerender(<Harness requestKey={1} />)
    expect(list.scrollToLocation).toHaveBeenCalled()

    for (const key of ['b:header', 'b:b1']) layOut(key)
    expect(list.scrollTo).toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
  })

  it('warns once when a cell lays out at the mirrored index under another key', () => {
    list.cellKeyOf = (sectionKey, itemKey) => `${sectionKey}/${itemKey}`
    const { rerender } = render(<Harness />)
    rerender(<Harness requestKey={1} />)
    expect(warn).not.toHaveBeenCalled()

    layOut('b/b1')
    layOut('b/header')
    layOut('b/b1')
    expect(list.scrollTo).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('app.sheet_section_anchor_fallback', {
      reason: 'layout',
      sectionId: 'b',
      expectedKey: B_FIRST_ROW.key,
      expectedIndex: B_FIRST_ROW.index,
      seenKey: 'b/b1',
      seenIndex: B_FIRST_ROW.index,
    })
  })

  it('warns once when the fallback has used up its retries, and again on the next landing', () => {
    const { rerender } = render(<Harness />)
    rerender(<Harness requestKey={1} />)
    for (let attempt = 0; attempt < 10; attempt++) failScroll()
    expect(warn).not.toHaveBeenCalled()

    failScroll()
    failScroll()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('app.sheet_section_anchor_fallback', {
      reason: 'retries',
      sectionId: 'b',
      expectedKey: B_FIRST_ROW.key,
      expectedIndex: B_FIRST_ROW.index,
    })

    rerender(<Harness requestKey={2} />)
    for (let attempt = 0; attempt < 11; attempt++) failScroll()
    expect(warn).toHaveBeenCalledTimes(2)
  })
})
