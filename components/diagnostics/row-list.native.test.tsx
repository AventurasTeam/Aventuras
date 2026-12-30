// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  Fragment,
  useImperativeHandle,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ExpansionProps, FocusProps, HubRowListProps, RowExpansion } from './row-list-shared'
import { HubRowList } from './row-list.native'
import { useListExpansion } from './use-list-expansion'

const tier = vi.hoisted(() => ({ current: 'phone' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.current }))

// The real package reaches react-native's Flow source, which the unit project can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type ScrollToIndexFailure = {
  index: number
  averageItemLength: number
  highestMeasuredFrameIndex: number
}

type LayoutEvent = { nativeEvent: { layout: { y: number; height: number } } }

type CapturedProps = {
  data: readonly string[]
  keyExtractor: (item: string) => string
  renderItem: (info: { item: string; index: number }) => ReactElement | null
  getItemLayout?: unknown
  initialNumToRender?: number
  keyboardShouldPersistTaps?: string
  maintainVisibleContentPosition?: { minIndexForVisible: number; autoscrollToTopThreshold?: number }
  ListFooterComponent?: ReactNode
  onLayout?: (event: LayoutEvent) => void
  onContentSizeChange?: (width: number, height: number) => void
  CellRendererComponent?: ComponentType<Record<string, unknown>>
  onScroll?: (event: { nativeEvent: { contentOffset: { y: number } } }) => void
  onScrollBeginDrag?: () => void
  onScrollEndDrag?: () => void
  onMomentumScrollEnd?: () => void
  onTouchStart?: () => void
  onScrollToIndexFailed?: (info: ScrollToIndexFailure) => void
}

const flatList = vi.hoisted(() => ({
  props: null as CapturedProps | null,
  scrollToIndex: vi.fn(),
  scrollToOffset: vi.fn(),
  // How many of the next scrollToIndex calls fail, as FlatList's do past the measured cells.
  failures: 0,
  // How many of the next aims that don't fail land before the row there has drawn.
  undrawn: 0,
  cellLayouts: new Map<string, (event: LayoutEvent) => void>(),
  // The tops FlatList's own cell handler heard, which it measures its rows by.
  heardTops: [] as [key: string, top: number][],
}))
const platform = vi.hoisted(() => ({ OS: 'android' }))
const ROW_HEIGHT = 50

function layOutCell(key: string, y: number) {
  flatList.cellLayouts.get(key)?.({ nativeEvent: { layout: { y, height: ROW_HEIGHT } } })
}

// Stands in for FlatList: scrollToIndex fails synchronously, as VirtualizedList's does, and no
// viewable items are reported, as with a scroll update pending.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<Record<string, unknown>>()
  return {
    ...rn,
    Platform: {
      ...(rn.Platform as object),
      get OS() {
        return platform.OS
      },
    },
    PixelRatio: { getPixelSizeForLayoutSize: (dp: number) => Math.round(dp * 2.625) },
    View: ({
      testID,
      onLayout,
      children,
    }: {
      testID?: string
      onLayout?: (event: LayoutEvent) => void
      children?: ReactNode
    }) => {
      if (testID !== undefined && onLayout !== undefined) {
        flatList.cellLayouts.set(testID, onLayout)
      }
      return <div>{children}</div>
    },
    FlatList: (props: CapturedProps & { ref?: Ref<unknown> }) => {
      flatList.props = props
      useImperativeHandle(props.ref, () => ({
        scrollToIndex: (params: { index: number; viewOffset?: number }) => {
          flatList.scrollToIndex(params)
          if (flatList.failures === 0) {
            if (flatList.undrawn > 0) {
              flatList.undrawn -= 1
              return
            }
            const key = props.keyExtractor(props.data[params.index]!)
            // Later, as a layout event is.
            setTimeout(() => layOutCell(key, params.index * ROW_HEIGHT), 16)
            return
          }
          flatList.failures -= 1
          props.onScrollToIndexFailed?.({
            index: params.index,
            averageItemLength: 50,
            highestMeasuredFrameIndex: 0,
          })
        },
        scrollToOffset: flatList.scrollToOffset,
      }))
      return (
        <>
          {props.data.map((item, index) => {
            const key = props.keyExtractor(item)
            const Cell = props.CellRendererComponent ?? Fragment
            const cellProps =
              props.CellRendererComponent === undefined
                ? {}
                : {
                    cellKey: key,
                    item,
                    index,
                    onLayout: (event: LayoutEvent) =>
                      flatList.heardTops.push([key, event.nativeEvent.layout.y]),
                    testID: key,
                  }
            return (
              <Cell key={key} {...cellProps}>
                {props.renderItem({ item, index })}
              </Cell>
            )
          })}
          {props.ListFooterComponent}
        </>
      )
    },
  }
})

const ITEMS = ['a', 'b', 'c', 'd']
const seen = new Map<string, RowExpansion | undefined>()

function renderRow(item: string, expansion: RowExpansion | undefined): ReactNode {
  seen.set(item, expansion)
  return null
}

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

function stubNavigation(initiallyFocused: boolean) {
  const listeners = new Map<string, Set<() => void>>()
  let focused = initiallyFocused
  return {
    isFocused: () => focused,
    addListener: (event: string, listener: () => void) => {
      const set = listeners.get(event) ?? new Set<() => void>()
      set.add(listener)
      listeners.set(event, set)
      return () => set.delete(listener)
    },
    emit(event: 'focus' | 'blur') {
      focused = event === 'focus'
      act(() => listeners.get(event)?.forEach((listener) => listener()))
    },
  }
}

function renderList(
  props: Partial<Pick<HubRowListProps<string>, 'items' | 'footer'>> &
    ExpansionProps &
    FocusProps = {},
  navigation?: ReturnType<typeof stubNavigation>,
) {
  const list = <HubRowList items={ITEMS} keyOf={(item) => item} renderRow={renderRow} {...props} />
  render(
    navigation === undefined ? (
      list
    ) : (
      <NavigationContext.Provider value={navigation as unknown as NavigationValue}>
        {list}
      </NavigationContext.Provider>
    ),
  )
}

function captured(): CapturedProps {
  if (flatList.props === null) throw new Error('FlatList was not rendered')
  return flatList.props
}

const VIEW_HEIGHT = 500

/** By default more rows than fit, so the list can scroll. */
function layOut(contentHeight = 2000) {
  act(() => {
    captured().onLayout?.({ nativeEvent: { layout: { y: 0, height: VIEW_HEIGHT } } })
    captured().onContentSizeChange?.(400, contentHeight)
  })
}

const scrollTo = (y: number) =>
  act(() => captured().onScroll?.({ nativeEvent: { contentOffset: { y } } }))

beforeEach(() => {
  flatList.props = null
  flatList.scrollToIndex.mockReset()
  flatList.scrollToOffset.mockReset()
  flatList.failures = 0
  flatList.undrawn = 0
  flatList.cellLayouts.clear()
  flatList.heardTops = []
  platform.OS = 'android'
  tier.current = 'phone'
  seen.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

type Slot = { expandedId: string | null; focusId: string | null }

/** A tab's list over its slot, as Call log and Logs wire it. */
function HubTab({ items }: { items: readonly string[] }) {
  const [slot, setSlot] = useState<Slot>({ expandedId: 'd', focusId: 'd' })
  const expansion = useListExpansion({ items, keyOf: (item) => item, slot, setSlot })
  return <HubRowList items={items} keyOf={(item) => item} renderRow={renderRow} {...expansion} />
}

function openRows(): string[] {
  return captured().data.filter((key) => seen.get(key)?.expanded)
}

// 96 dp at a density of 2.625: Android compares the threshold with physical pixels.
const FOLLOWS_THE_TOP = { autoscrollToTopThreshold: 252 }
// The key is absent, not undefined: Android reads a present one as a number.
const HOLDS_ITS_PLACE = {}

/** Without its index, which steers the render window (`row-list.native.window.test.tsx`). */
function scrollAnchor() {
  const anchor = captured().maintainVisibleContentPosition
  if (anchor === undefined) return undefined
  const { minIndexForVisible: _index, ...rest } = anchor
  return rest
}

describe('an arrival on phone', () => {
  it("opens the row's Sheet once the list has landed on it", () => {
    vi.useFakeTimers()
    flatList.failures = 30
    render(<HubTab items={ITEMS} />)
    layOut()
    act(() => vi.advanceTimersByTime(50 * 30))
    expect(openRows()).toEqual([])

    act(() => vi.advanceTimersByTime(50))

    expect(openRows()).toEqual(['d'])
  })

  it('opens no Sheet after a drag while the list looks for the row', () => {
    vi.useFakeTimers()
    flatList.failures = 30
    render(<HubTab items={ITEMS} />)
    layOut()

    act(() => captured().onScrollBeginDrag?.())
    act(() => vi.advanceTimersByTime(5000))

    expect(openRows()).toEqual([])
  })

  it('opens no Sheet for a row the list gave up on', () => {
    vi.useFakeTimers()
    flatList.failures = Infinity
    render(<HubTab items={ITEMS} />)
    layOut()
    act(() => vi.advanceTimersByTime(20_000))
    const aims = flatList.scrollToIndex.mock.calls.length
    act(() => vi.advanceTimersByTime(1000))

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(aims)
    expect(openRows()).toEqual([])
  })

  it.each([
    ['closes', 0, () => seen.get('d')?.onExpandedChange(false)],
    ['never opened, for a drag', 99, () => captured().onScrollBeginDrag?.()],
  ])('leaves no row open for a wider tier once its Sheet %s', (_, failures, end) => {
    vi.useFakeTimers()
    flatList.failures = failures
    const { rerender } = render(<HubTab items={ITEMS} />)
    layOut()
    act(() => vi.advanceTimersByTime(50))

    act(end)
    tier.current = 'desktop'
    rerender(<HubTab items={ITEMS} />)

    expect(openRows()).toEqual([])
  })
})

describe('an open row on phone', () => {
  function landedTab() {
    vi.useFakeTimers()
    const view = render(<HubTab items={ITEMS} />)
    layOut()
    act(() => vi.advanceTimersByTime(50))
    return view
  }

  it('holds the list from the arrival on, through the rows that come in above', () => {
    vi.useFakeTimers()
    flatList.failures = 3
    const { rerender } = render(<HubTab items={ITEMS} />)
    layOut()
    expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
    act(() => vi.advanceTimersByTime(50 * 4))
    expect(openRows()).toEqual(['d'])
    expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)

    const aims = flatList.scrollToIndex.mock.calls.length
    rerender(<HubTab items={['new 2', 'new 1', ...ITEMS]} />)
    act(() => vi.advanceTimersByTime(1000))

    expect(openRows()).toEqual(['d'])
    expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(aims)
  })

  it('lets the list follow again once its Sheet closes', () => {
    landedTab()

    act(() => seen.get('d')?.onExpandedChange(false))

    expect(openRows()).toEqual([])
    expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
  })

  it('ends with a row that leaves the list, for good, and the list follows again', () => {
    const { rerender } = landedTab()

    rerender(<HubTab items={['a', 'b', 'c']} />)
    expect(openRows()).toEqual([])
    expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)

    rerender(<HubTab items={ITEMS} />)
    expect(openRows()).toEqual([])
    expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
  })

  it('leaves the list following after a drag ends the search', () => {
    vi.useFakeTimers()
    flatList.failures = 30
    render(<HubTab items={ITEMS} />)
    layOut()

    act(() => captured().onScrollBeginDrag?.())
    act(() => captured().onScrollEndDrag?.())

    expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
  })
})

describe('the native hub row list', () => {
  it('hands every row no expansion without the single-open props', () => {
    renderList()

    expect([...seen.keys()]).toEqual(ITEMS)
    expect([...seen.values()].every((expansion) => expansion === undefined)).toBe(true)
  })

  it('holds one open row: opening sets its key, closing the open row clears it', () => {
    const onExpandedChange = vi.fn()
    renderList({ expandedId: 'b', onExpandedChange })

    expect(seen.get('b')?.expanded).toBe(true)
    expect(seen.get('a')?.expanded).toBe(false)
    seen.get('c')?.onExpandedChange(true)
    expect(onExpandedChange).toHaveBeenLastCalledWith('c')
    seen.get('b')?.onExpandedChange(false)
    expect(onExpandedChange).toHaveBeenLastCalledWith(null)

    onExpandedChange.mockClear()
    seen.get('a')?.onExpandedChange(false)
    expect(onExpandedChange).not.toHaveBeenCalled()
  })

  it('hands every row its state with nothing open', () => {
    renderList({ expandedId: null, onExpandedChange: vi.fn() })

    expect([...seen.values()].map((expansion) => expansion?.expanded)).toEqual([
      false,
      false,
      false,
      false,
    ])
  })

  it.each([
    ['an open row in the list', 'b', HOLDS_ITS_PLACE],
    // Tablet's slot keeps the id of a row a filter hides or the buffer dropped.
    ['an open row the list does not have', 'zz', FOLLOWS_THE_TOP],
    ['no open row', null, FOLLOWS_THE_TOP],
  ])('with %s, holds or follows the top', (_, expandedId, anchor) => {
    renderList({ expandedId, onExpandedChange: vi.fn() })
    layOut()

    expect(scrollAnchor()).toStrictEqual(anchor)
  })

  // Each insert VirtualizedList anchors freezes its window until a scroll event, which a list that
  // can't scroll never sends.
  it.each([
    ['holding', 'b', HOLDS_ITS_PLACE],
    ['following', null, FOLLOWS_THE_TOP],
  ])(
    'anchors nothing while its rows fit, %s or not, and does once they do not',
    (_, id, anchor) => {
      renderList({ expandedId: id, onExpandedChange: vi.fn() })
      expect(scrollAnchor()).toBeUndefined()

      layOut(VIEW_HEIGHT)
      expect(scrollAnchor()).toBeUndefined()

      act(() => captured().onContentSizeChange?.(400, VIEW_HEIGHT + 1))
      expect(scrollAnchor()).toStrictEqual(anchor)

      act(() => captured().onContentSizeChange?.(400, VIEW_HEIGHT - 1))
      expect(scrollAnchor()).toBeUndefined()
    },
  )

  // A covered screen's list is detached: inserts would move its render window, and the scroll event
  // that brings it back never comes.
  it('anchors nothing while another screen covers it, and does again once that is gone', () => {
    const navigation = stubNavigation(true)
    renderList({ expandedId: 'b', onExpandedChange: vi.fn() }, navigation)
    layOut()
    expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)

    navigation.emit('blur')
    expect(scrollAnchor()).toBeUndefined()

    navigation.emit('focus')
    expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
  })

  // An insert pushes the last row past the render window until its next update; the first rows are
  // always rendered.
  it('keeps every row of a list that has fit rendered', () => {
    renderList()
    act(() => captured().onLayout?.({ nativeEvent: { layout: { y: 0, height: VIEW_HEIGHT } } }))
    expect(captured().initialNumToRender).toBe(10)
    layOut(2000)
    expect(captured().initialNumToRender).toBe(10)

    act(() => captured().onContentSizeChange?.(400, VIEW_HEIGHT))
    expect(captured().initialNumToRender).toBe(40)

    act(() => captured().onContentSizeChange?.(400, 2000))
    expect(captured().initialNumToRender).toBe(40)
  })

  // The first ten rows of any list fit a tall enough view.
  it.each([
    [40, 40],
    [41, 10],
  ])('reads %i rows whose first batch fits as rendering %i', (count, rendered) => {
    renderList({ items: Array.from({ length: count }, (_, index) => `row ${index}`) })
    layOut(VIEW_HEIGHT)

    expect(captured().initialNumToRender).toBe(rendered)
  })

  it('hands iOS the threshold in points', () => {
    platform.OS = 'ios'
    renderList()
    layOut()

    expect(scrollAnchor()).toStrictEqual({ autoscrollToTopThreshold: 96 })
  })

  describe('following at the top', () => {
    // Past any offset, yet within the 32 bits Android reads.
    const FOLLOWS_FROM_ANYWHERE = { autoscrollToTopThreshold: 2 ** 30 }

    function followedList(items = ITEMS, navigation = stubNavigation(true)) {
      vi.useFakeTimers()
      const list = (rows: readonly string[], open: string | null = null) => (
        <NavigationContext.Provider value={navigation as unknown as NavigationValue}>
          <HubRowList
            items={rows}
            keyOf={(item) => item}
            renderRow={renderRow}
            expandedId={open}
            onExpandedChange={() => {}}
          />
        </NavigationContext.Provider>
      )
      const { rerender } = render(list(items))
      layOut()
      let shown: readonly string[] = items
      const land = (row: string, open: string | null = null) => {
        shown = [row, ...shown]
        rerender(list(shown, open))
      }
      return { land, update: () => rerender(list([...shown])) }
    }

    it('goes on through landings closer together than the glide back, and half a second more', () => {
      const { land } = followedList()
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)

      land('new 1')
      scrollTo(300)
      act(() => vi.advanceTimersByTime(400))
      land('new 2')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_FROM_ANYWHERE)
      act(() => vi.advanceTimersByTime(499))
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_FROM_ANYWHERE)
      act(() => vi.advanceTimersByTime(1))
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)

      land('new 3')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    })

    it.each([
      ['no farther than 96 dp from it', () => scrollTo(97)],
      [
        'not after a drag, until the list is back at its top',
        () => {
          act(() => captured().onScrollBeginDrag?.())
          scrollTo(60)
          act(() => captured().onScrollEndDrag?.())
          act(() => captured().onMomentumScrollEnd?.())
        },
      ],
    ])('starts at the top: %s', (_, leave) => {
      const { land } = followedList()
      leave()
      land('new 1')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
      scrollTo(0)
      land('new 2')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_FROM_ANYWHERE)
    })

    it('ends at a drag', () => {
      const { land } = followedList()
      land('new 1')
      act(() => captured().onScrollBeginDrag?.())
      scrollTo(60)
      act(() => captured().onScrollEndDrag?.())
      act(() => captured().onMomentumScrollEnd?.())
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
      land('new 2')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    })

    // A row that landed as the drag began can pull the list to its top under the finger.
    it('follows nothing from a drag until the list rests, at its top meanwhile or not', () => {
      const { land } = followedList()
      act(() => captured().onScrollBeginDrag?.())
      scrollTo(0)
      land('new 1')
      expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
      scrollTo(300)
      act(() => captured().onScrollEndDrag?.())
      land('new 2')
      expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)

      act(() => captured().onMomentumScrollEnd?.())
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
      land('new 3')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    })

    function leaveTheApp() {
      const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      visible.mockReturnValue('visible')
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
    }

    // Android sends no end for a drag it takes away, as a swipe up for Home does.
    it.each<[string, (navigation: ReturnType<typeof stubNavigation>) => void]>([
      ['a new touch of the list', () => act(() => captured().onTouchStart?.())],
      [
        'another screen over it',
        (navigation) => {
          act(() => void navigation.emit('blur'))
          act(() => void navigation.emit('focus'))
        },
      ],
      ['the app leaving the screen', leaveTheApp],
    ])('lets go of a drag that never ends at %s', (_, sign) => {
      const navigation = stubNavigation(true)
      const { land } = followedList(ITEMS, navigation)
      act(() => captured().onScrollBeginDrag?.())
      land('new 1')
      expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)

      sign(navigation)
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
      land('new 2')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_FROM_ANYWHERE)
    })

    // iOS ends each drag it takes away, and tells of a second finger on the list as a touch start.
    it('keeps the hold on iOS through a second finger', () => {
      platform.OS = 'ios'
      followedList()
      act(() => captured().onScrollBeginDrag?.())
      act(() => captured().onTouchStart?.())
      expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
    })

    // A tap that stops a fling takes the event that says the list rests with it.
    it.each([
      ['the finger lifts there', () => scrollTo(0), () => {}],
      ['it comes back there', () => scrollTo(300), () => scrollTo(0)],
    ])('follows again at the top with no word that the list rests: %s', (_, before, after) => {
      const { land } = followedList()
      act(() => captured().onScrollBeginDrag?.())
      before()
      act(() => captured().onScrollEndDrag?.())
      after()
      land('new 1')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_FROM_ANYWHERE)
    })

    it('is not kept up by a change to a row that is there', () => {
      const { land, update } = followedList()
      land('new 1')
      act(() => vi.advanceTimersByTime(400))
      update()
      act(() => vi.advanceTimersByTime(100))
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    })

    it('gives way to an open row, and does not come back with its closing', () => {
      const { land } = followedList()
      land('new 1')
      land('new 2', 'new 1')
      expect(scrollAnchor()).toStrictEqual(HOLDS_ITS_PLACE)
      scrollTo(300)
      land('new 3')
      expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    })
  })

  it('renders only the new row when one lands above, and only the two an opening changes', () => {
    const rendered: string[] = []
    const countRow = (item: string): ReactNode => {
      rendered.push(item)
      return null
    }
    const keyOf = (item: string) => item
    const list = (items: readonly string[], expandedId: string) => (
      <HubRowList
        items={items}
        keyOf={keyOf}
        renderRow={countRow}
        expandedId={expandedId}
        // New every render: the list must not pass that on to its rows.
        onExpandedChange={() => {}}
      />
    )
    const { rerender } = render(list(ITEMS, 'b'))
    layOut()
    expect(rendered).toEqual(['a', 'b', 'c', 'd'])

    rendered.length = 0
    rerender(list(['new', ...ITEMS], 'b'))
    expect(rendered).toEqual(['new'])

    rendered.length = 0
    rerender(list(['new', ...ITEMS], 'c'))
    expect(rendered).toEqual(['b', 'c'])
  })

  // Android takes a spacer as its anchor when the view starts exactly on the row under it.
  describe('holding at the top', () => {
    const OFF_THE_TOP = [{ offset: 1, animated: false }]

    it('stands just off the top from the hold on, once laid out', () => {
      renderList({ expandedId: 'b', onExpandedChange: vi.fn() })
      expect(flatList.scrollToOffset).not.toHaveBeenCalled()

      layOut()
      expect(flatList.scrollToOffset.mock.calls).toEqual([OFF_THE_TOP])
    })

    it('waits until there is somewhere to scroll', () => {
      renderList({ expandedId: 'b', onExpandedChange: vi.fn() })
      layOut(VIEW_HEIGHT)
      expect(flatList.scrollToOffset).not.toHaveBeenCalled()

      act(() => captured().onContentSizeChange?.(400, VIEW_HEIGHT + 50))
      expect(flatList.scrollToOffset.mock.calls).toEqual([OFF_THE_TOP])
    })

    it('stays where a scrolled list is', () => {
      const list = (expandedId: string | null) => (
        <HubRowList
          items={ITEMS}
          keyOf={(item) => item}
          renderRow={renderRow}
          expandedId={expandedId}
          onExpandedChange={() => {}}
        />
      )
      const { rerender } = render(list(null))
      layOut()
      scrollTo(300)

      rerender(list('b'))

      expect(flatList.scrollToOffset).not.toHaveBeenCalled()
    })

    it('steps off again when a scroll settles at the top, but never under a drag', () => {
      renderList({ expandedId: 'b', onExpandedChange: vi.fn() })
      layOut()
      flatList.scrollToOffset.mockClear()

      scrollTo(40)
      scrollTo(0)
      expect(flatList.scrollToOffset.mock.calls).toEqual([OFF_THE_TOP])

      act(() => captured().onScrollBeginDrag?.())
      scrollTo(0)
      expect(flatList.scrollToOffset).toHaveBeenCalledTimes(1)

      act(() => captured().onScrollEndDrag?.())
      expect(flatList.scrollToOffset).toHaveBeenCalledTimes(2)
    })

    // Android sends no end-drag for a drag it cancels.
    it('steps off for a hold that begins after a drag the system cancelled', () => {
      const list = (expandedId: string | null) => (
        <HubRowList
          items={ITEMS}
          keyOf={(item) => item}
          renderRow={renderRow}
          expandedId={expandedId}
          onExpandedChange={() => {}}
        />
      )
      const { rerender } = render(list(null))
      layOut()
      act(() => captured().onScrollBeginDrag?.())

      rerender(list('b'))

      expect(flatList.scrollToOffset.mock.calls).toEqual([OFF_THE_TOP])
    })

    // A bounce past the top sends offsets below 0, and only Android's rounding needs the step.
    it('leaves a held list on iOS alone, a bounce past its top included', () => {
      platform.OS = 'ios'
      renderList({ expandedId: 'b', onExpandedChange: vi.fn() })
      layOut()
      scrollTo(-30)
      scrollTo(0)

      expect(flatList.scrollToOffset).not.toHaveBeenCalled()
    })

    it('leaves a list that follows at the top', () => {
      renderList({ expandedId: null, onExpandedChange: vi.fn() })
      layOut()
      scrollTo(40)
      scrollTo(0)

      expect(flatList.scrollToOffset).not.toHaveBeenCalled()
    })
  })

  it('keeps the rows in view through inserts above and measures every row itself', () => {
    renderList({ footer: <span>Load older</span> })
    layOut()

    expect(scrollAnchor()).toStrictEqual(FOLLOWS_THE_TOP)
    expect(captured().getItemLayout).toBeUndefined()
    expect(captured().keyboardShouldPersistTaps).toBe('handled')
    expect(captured().keyExtractor('c')).toBe('c')
    expect(screen.getByText('Load older')).toBeTruthy()
  })

  it("passes a cell's layout on, for FlatList to measure its rows by", () => {
    renderList()
    layOutCell('b', 50)

    expect(flatList.heardTops).toEqual([['b', 50]])
  })

  it("answers a row's press with the newest handler, though the row has not rendered again", () => {
    const first = vi.fn()
    const second = vi.fn()
    const keyOf = (item: string) => item
    const list = (onExpandedChange: (id: string | null) => void) => (
      <HubRowList
        items={ITEMS}
        keyOf={keyOf}
        renderRow={renderRow}
        expandedId={null}
        onExpandedChange={onExpandedChange}
      />
    )
    const { rerender } = render(list(first))
    rerender(list(second))

    seen.get('b')?.onExpandedChange(true)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledWith('b')
  })

  it('reports a focus no row has done at once, before any layout', () => {
    const onFocusDone = vi.fn()
    renderList({ focusId: 'zz', onFocusDone })

    expect(onFocusDone).toHaveBeenCalledTimes(1)
    expect(flatList.scrollToIndex).not.toHaveBeenCalled()
  })

  it('waits for the layout, then scrolls the focus row to the top and reports it done', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    renderList({ focusId: 'c', onFocusDone })

    expect(flatList.scrollToIndex).not.toHaveBeenCalled()
    expect(onFocusDone).not.toHaveBeenCalled()

    layOut()

    expect(flatList.scrollToIndex).toHaveBeenCalledWith({
      index: 2,
      viewPosition: 0,
      viewOffset: 0,
      animated: false,
    })
    act(() => vi.advanceTimersByTime(50))
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  // Below the highest measured cell a target not measured itself lands at an average, unreported.
  it('aims again once the rows around the target have measured, and only then reports it done', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    renderList({ focusId: 'c', onFocusDone })
    layOut()

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 100, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)

    const aims = flatList.scrollToOffset.mock.calls.length
    act(() => vi.advanceTimersByTime(1000))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    expect(flatList.scrollToOffset).toHaveBeenCalledTimes(aims)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('goes to the end of the measured rows for one past them, and again as more measure', () => {
    vi.useFakeTimers()
    flatList.failures = 2
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    // Three rows of the average height come to less than the rows measured so far.
    layOut(VIEW_HEIGHT + 400)

    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 400, animated: false })
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(3)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 150, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  // The buffers hold 500 rows, and a try takes FlatList a handful of rows further.
  it('goes on for as long as the row takes to measure, then reports it done once', () => {
    vi.useFakeTimers()
    flatList.failures = 200
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    layOut()

    act(() => vi.advanceTimersByTime(50 * 200))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(201)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1000))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(201)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  // VirtualizedList freezes from an insert until a scroll event, and a repeated aim sends none.
  it('never aims at the same place twice running while it looks', () => {
    vi.useFakeTimers()
    flatList.failures = 4
    flatList.undrawn = 99
    renderList({ focusId: 'd', onFocusDone: () => {} })
    layOut(VIEW_HEIGHT + 100)
    act(() => vi.advanceTimersByTime(50 * 3))

    const offsets = flatList.scrollToOffset.mock.calls.map(([params]) => params.offset)
    expect(offsets.slice(-4)).toEqual([100, 99, 100, 99])

    flatList.scrollToIndex.mockClear()
    act(() => vi.advanceTimersByTime(50 * 4))
    expect(flatList.scrollToIndex.mock.calls.map(([params]) => params.viewOffset)).toEqual([
      0, 1, 0, 1,
    ])
  })

  it('aims until the row itself has measured, not just until an aim stops failing', () => {
    vi.useFakeTimers()
    flatList.undrawn = 3
    const onFocusDone = vi.fn()
    renderList({ focusId: 'c', onFocusDone })
    layOut()

    act(() => vi.advanceTimersByTime(50 * 3))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(4)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 100, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('aims twice even at a row already measured', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    renderList({ focusId: 'b', onFocusDone })
    layOutCell('b', 50)
    layOut()

    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 50, animated: false })
    expect(onFocusDone).not.toHaveBeenCalled()

    layOutCell('b', 57)
    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 57, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('lands while rows keep arriving above, faster than it aims', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    const list = (items: readonly string[]) => (
      <HubRowList
        items={items}
        keyOf={(item) => item}
        renderRow={renderRow}
        focusId="c"
        onFocusDone={onFocusDone}
      />
    )
    let items: readonly string[] = ITEMS
    const { rerender } = render(list(items))
    layOut()

    for (let arrivals = 1; arrivals <= 5; arrivals += 1) {
      items = [`new ${arrivals}`, ...items]
      rerender(list(items))
      act(() => vi.advanceTimersByTime(20))
    }

    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  // The end of the content is the end of the rows measured so far: an aim past it stops short.
  it('waits for the rows below to measure, so the row can reach the top', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    renderList({ focusId: 'b', onFocusDone })
    layOutCell('b', 90)
    layOut(VIEW_HEIGHT + 60)
    flatList.scrollToOffset.mockClear()

    act(() => vi.advanceTimersByTime(50 * 3))
    // Never twice at one place, as with a row not measured yet.
    expect(flatList.scrollToOffset.mock.calls.map(([params]) => params.offset)).toEqual([
      59, 60, 59,
    ])
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => captured().onContentSizeChange?.(400, VIEW_HEIGHT + 90))
    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 90, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('takes a row near the end as close to the top as it goes, once the last row has measured', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    renderList({ focusId: 'c', onFocusDone })
    layOutCell('c', 100)
    layOut(VIEW_HEIGHT + 60)
    act(() => vi.advanceTimersByTime(50 * 3))
    expect(onFocusDone).not.toHaveBeenCalled()

    layOutCell('d', 150)
    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 100, animated: false })
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['rows landing above', ['new', ...ITEMS], 'd'],
    ['the last row leaving', ['new', 'a', 'b', 'c'], 'c'],
  ])('knows the last row through %s', (_, items, last) => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    const list = (rows: readonly string[]) => (
      <HubRowList
        items={rows}
        keyOf={(item) => item}
        renderRow={renderRow}
        focusId="b"
        onFocusDone={onFocusDone}
      />
    )
    const { rerender } = render(list(ITEMS))
    layOutCell('b', 90)
    layOut(VIEW_HEIGHT + 60)

    rerender(list(items))
    act(() => vi.advanceTimersByTime(50 * 3))
    expect(onFocusDone).not.toHaveBeenCalled()

    layOutCell(last, 200)
    act(() => vi.advanceTimersByTime(50))
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('looks for a row again once its cell has unmounted', () => {
    vi.useFakeTimers()
    const list = (items: readonly string[], focusId: string | null) => (
      <HubRowList
        items={items}
        keyOf={(item) => item}
        renderRow={renderRow}
        focusId={focusId}
        onFocusDone={() => {}}
      />
    )
    const { rerender } = render(list(ITEMS, null))
    layOut()
    layOutCell('d', 150)
    rerender(list(['a', 'b', 'c'], null))
    rerender(list(ITEMS, 'd'))
    act(() => vi.advanceTimersByTime(50))

    // Its old top is no place to scroll to.
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    expect(flatList.scrollToOffset).not.toHaveBeenCalledWith({ offset: 150, animated: false })
  })

  it('ends the focus when the user drags, with no row left to open', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const calls: string[] = []
    renderList({
      focusId: 'd',
      onFocusDone: () => calls.push('done'),
      expandedId: null,
      onExpandedChange: (id) => calls.push(`open ${id}`),
    })
    layOut()
    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)

    act(() => captured().onScrollBeginDrag?.())
    act(() => vi.advanceTimersByTime(1000))

    expect(calls).toEqual(['done', 'open null'])
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
  })

  // The Delta log hides its rows while the search runs, so one without an end hides them for good.
  it('gives a row up after 15 s that bring it no nearer, with none left to open', () => {
    vi.useFakeTimers()
    flatList.failures = Infinity
    const calls: string[] = []
    renderList({
      focusId: 'd',
      onFocusDone: () => calls.push('done'),
      expandedId: null,
      onExpandedChange: (id) => calls.push(`open ${id}`),
    })
    layOut()

    act(() => vi.advanceTimersByTime(14_900))
    expect(calls).toEqual([])

    act(() => vi.advanceTimersByTime(200))
    expect(calls).toEqual(['done', 'open null'])

    flatList.scrollToIndex.mockClear()
    act(() => vi.advanceTimersByTime(1000))
    expect(flatList.scrollToIndex).not.toHaveBeenCalled()
  })

  it('goes on past 15 s while it still brings rows in, and counts from the last of them', () => {
    vi.useFakeTimers()
    flatList.failures = Infinity
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    layOut()
    act(() => vi.advanceTimersByTime(10_000))
    layOut(3000)

    act(() => vi.advanceTimersByTime(14_900))
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(200))
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  // Android runs no timers for an app in the background, while its clock goes on.
  it('goes on with a search the app was away from for longer than that', () => {
    vi.useFakeTimers()
    flatList.failures = 5
    const calls: string[] = []
    renderList({
      focusId: 'd',
      onFocusDone: () => calls.push('done'),
      expandedId: null,
      onExpandedChange: (id) => calls.push(`open ${id}`),
    })
    layOut()
    act(() => vi.advanceTimersByTime(100))

    vi.setSystemTime(Date.now() + 20_000)
    act(() => vi.advanceTimersByTime(1000))

    expect(calls).toEqual(['done'])
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(6)
  })

  // Tablet's slot opens the row as the arrival applies, before the list has looked for it.
  it('leaves a row that was open from the start open when the user drags', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const onFocusDone = vi.fn()
    const onExpandedChange = vi.fn()
    renderList({ focusId: 'd', onFocusDone, expandedId: 'd', onExpandedChange })
    layOut()

    act(() => captured().onScrollBeginDrag?.())

    expect(onFocusDone).toHaveBeenCalledTimes(1)
    expect(onExpandedChange).not.toHaveBeenCalled()
  })

  it('leaves the open row alone on a drag once the focus has ended', () => {
    vi.useFakeTimers()
    const onFocusDone = vi.fn()
    const onExpandedChange = vi.fn()
    renderList({ focusId: 'c', onFocusDone, expandedId: 'c', onExpandedChange })
    layOut()
    act(() => vi.advanceTimersByTime(50))
    expect(onFocusDone).toHaveBeenCalledTimes(1)

    act(() => captured().onScrollBeginDrag?.())

    expect(onFocusDone).toHaveBeenCalledTimes(1)
    expect(onExpandedChange).not.toHaveBeenCalled()
  })

  it('ends the focus when the user opens another row, which stays the open one', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const calls: string[] = []
    renderList({
      focusId: 'd',
      onFocusDone: () => calls.push('done'),
      expandedId: null,
      onExpandedChange: (id) => calls.push(`open ${id}`),
    })
    layOut()

    act(() => seen.get('b')?.onExpandedChange(true))
    act(() => vi.advanceTimersByTime(1000))

    expect(calls).toEqual(['done', 'open b'])
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
  })

  it('stops looking when the screen loses focus, and looks again when it returns', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const navigation = stubNavigation(true)
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone }, navigation)
    layOut()
    act(() => vi.advanceTimersByTime(50))

    navigation.emit('blur')
    act(() => vi.advanceTimersByTime(1000))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    act(() => captured().onScrollBeginDrag?.())
    expect(onFocusDone).not.toHaveBeenCalled()

    flatList.failures = 0
    navigation.emit('focus')
    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(3)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('stops looking when it unmounts', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    layOut()

    cleanup()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(1000)

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    expect(onFocusDone).not.toHaveBeenCalled()
  })

  it.each([
    ['between retries', 99],
    ['before the second aim', 0],
  ])('reports a focus row that leaves the list %s done, without scrolling again', (_, failures) => {
    vi.useFakeTimers()
    flatList.failures = failures
    const onFocusDone = vi.fn()
    const list = (items: readonly string[]) => (
      <HubRowList
        items={items}
        keyOf={(item) => item}
        renderRow={renderRow}
        focusId="d"
        onFocusDone={onFocusDone}
      />
    )
    const { rerender } = render(list(ITEMS))
    layOut()
    expect(onFocusDone).not.toHaveBeenCalled()

    rerender(list(['a', 'b', 'c']))
    act(() => vi.advanceTimersByTime(50))

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('neither scrolls nor reports under a navigator that is not focused, then does once it is', () => {
    vi.useFakeTimers()
    const navigation = stubNavigation(false)
    const onFocusDone = vi.fn()
    renderList({ focusId: 'c', onFocusDone }, navigation)
    layOut()

    expect(flatList.scrollToIndex).not.toHaveBeenCalled()
    expect(onFocusDone).not.toHaveBeenCalled()

    navigation.emit('focus')

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(50))
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('does not report an absent focus under a navigator that is not focused, then does once it is', () => {
    const navigation = stubNavigation(false)
    const onFocusDone = vi.fn()
    renderList({ focusId: 'zz', onFocusDone }, navigation)
    layOut()

    expect(onFocusDone).not.toHaveBeenCalled()

    navigation.emit('focus')

    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })
})
