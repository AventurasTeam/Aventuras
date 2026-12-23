// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  Fragment,
  useImperativeHandle,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { HubRowListProps, RowExpansion } from './row-list-shared'
import { HubRowList } from './row-list.native'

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

type CapturedProps = {
  data: readonly string[]
  keyExtractor: (item: string) => string
  renderItem: (info: { item: string; index: number }) => ReactElement | null
  getItemLayout?: unknown
  keyboardShouldPersistTaps?: string
  maintainVisibleContentPosition?: { minIndexForVisible: number; autoscrollToTopThreshold?: number }
  ListFooterComponent?: ReactNode
  onLayout?: () => void
  onScrollToIndexFailed?: (info: ScrollToIndexFailure) => void
}

const flatList = vi.hoisted(() => ({
  props: null as CapturedProps | null,
  scrollToIndex: vi.fn(),
  scrollToOffset: vi.fn(),
  // How many of the next scrollToIndex calls fail, as FlatList's do past the measured cells.
  failures: 0,
}))

// The list's own behaviour is under test, not FlatList's: a stand-in captures its props, fails
// scrollToIndex synchronously as VirtualizedList does, and renders every row.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<Record<string, unknown>>()
  return {
    ...rn,
    FlatList: (props: CapturedProps & { ref?: Ref<unknown> }) => {
      flatList.props = props
      useImperativeHandle(props.ref, () => ({
        scrollToIndex: (params: { index: number }) => {
          flatList.scrollToIndex(params)
          if (flatList.failures === 0) return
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
          {props.data.map((item, index) => (
            <Fragment key={props.keyExtractor(item)}>{props.renderItem({ item, index })}</Fragment>
          ))}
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
  props: Partial<HubRowListProps<string>> = {},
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

function layOut() {
  act(() => captured().onLayout?.())
}

beforeEach(() => {
  flatList.props = null
  flatList.scrollToIndex.mockReset()
  flatList.scrollToOffset.mockReset()
  flatList.failures = 0
  seen.clear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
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

  it('keeps the rows in view through inserts above and measures every row itself', () => {
    renderList({ footer: <span>Load older</span> })

    expect(captured().maintainVisibleContentPosition).toEqual({
      minIndexForVisible: 0,
      autoscrollToTopThreshold: 96,
    })
    expect(captured().getItemLayout).toBeUndefined()
    expect(captured().keyboardShouldPersistTaps).toBe('handled')
    expect(captured().keyExtractor('c')).toBe('c')
    expect(screen.getByText('Load older')).toBeTruthy()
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
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    expect(flatList.scrollToIndex).toHaveBeenLastCalledWith({
      index: 2,
      viewPosition: 0,
      animated: false,
    })
    expect(onFocusDone).toHaveBeenCalledTimes(1)

    act(() => vi.advanceTimersByTime(1000))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('retries a scroll past the measured cells as they measure', () => {
    vi.useFakeTimers()
    flatList.failures = 2
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    layOut()

    expect(flatList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 150, animated: false })
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(3)
    expect(onFocusDone).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(50))
    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(4)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
  })

  it('reports the focus done after its last retry, so it never sticks', () => {
    vi.useFakeTimers()
    flatList.failures = 99
    const onFocusDone = vi.fn()
    renderList({ focusId: 'd', onFocusDone })
    layOut()

    act(() => vi.advanceTimersByTime(50 * 10))

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(11)
    expect(onFocusDone).toHaveBeenCalledTimes(1)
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
