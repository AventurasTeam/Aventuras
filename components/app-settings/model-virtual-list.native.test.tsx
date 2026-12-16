// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import {
  createRef,
  Fragment,
  useEffect,
  useImperativeHandle,
  type ReactElement,
  type Ref,
} from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'

import type { ModelVirtualListHandle } from './model-virtual-list-types'
import { ModelVirtualList } from './model-virtual-list.native'

type ScrollEvent = { nativeEvent: { contentOffset: { x: number; y: number } } }

type CapturedProps = {
  data: readonly string[]
  style?: unknown
  keyExtractor: (item: string) => string
  getItemLayout?: (data: unknown, index: number) => unknown
  onScroll?: (event: ScrollEvent) => void
  onScrollBeginDrag?: (event: ScrollEvent) => void
  onMomentumScrollBegin?: (event: ScrollEvent) => void
  renderItem: (info: { item: string; index: number }) => ReactElement<{
    onLayout?: (event: { nativeEvent: { layout: { height: number } } }) => void
  }>
}

const flatList = vi.hoisted(() => ({
  props: null as CapturedProps | null,
  scrollToIndex: vi.fn(),
}))

// The list's own behaviour is under test, not FlatList's: a stand-in captures the props it gets and
// renders every row in a cell keyed as FlatList keys its cells.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<Record<string, unknown>>()
  return {
    ...rn,
    FlatList: (props: CapturedProps & { ref?: Ref<unknown> }) => {
      flatList.props = props
      useImperativeHandle(props.ref, () => ({ scrollToIndex: flatList.scrollToIndex }))
      return props.data.map((item, index) => (
        <Fragment key={props.keyExtractor(item)}>{props.renderItem({ item, index })}</Fragment>
      ))
    },
  }
})

const ITEMS = Array.from({ length: 469 }, (_, index) => `model-${index}`)

function renderList(handle = createRef<ModelVirtualListHandle>(), onUserScroll?: () => void) {
  render(
    <ModelVirtualList
      ref={handle}
      onUserScroll={onUserScroll}
      items={ITEMS}
      keyOf={(item) => item}
      renderItem={() => <></>}
      maxHeight={420}
      estimatedRowHeight={44}
    />,
  )
  return handle
}

function captured(): CapturedProps {
  if (flatList.props === null) throw new Error('FlatList was not rendered')
  return flatList.props
}

function layOutFirstRow(height: number) {
  const firstRow = captured().renderItem({ item: ITEMS[0]!, index: 0 })
  act(() => firstRow.props.onLayout?.({ nativeEvent: { layout: { height } } }))
}

beforeEach(() => {
  flatList.props = null
  flatList.scrollToIndex.mockReset()
})

afterEach(cleanup)

describe('the native model list', () => {
  it('lays every row out at the estimate until a row has laid out', () => {
    renderList()

    expect(captured().getItemLayout?.(ITEMS, 300)).toEqual({
      length: 44,
      offset: 13200,
      index: 300,
    })
  })

  it("lays every row out at the first row's measured height", () => {
    renderList()

    layOutFirstRow(38.5)

    expect(captured().getItemLayout?.(ITEMS, 300)).toEqual({
      length: 38.5,
      offset: 11550,
      index: 300,
    })
  })

  it('follows the first row when its height changes', () => {
    renderList()

    layOutFirstRow(38.5)
    layOutFirstRow(50)

    expect(captured().getItemLayout?.(ITEMS, 10)).toEqual({ length: 50, offset: 500, index: 10 })
  })

  it('ignores a zero height', () => {
    renderList()

    layOutFirstRow(0)
    expect(captured().getItemLayout?.(ITEMS, 10)).toEqual({ length: 44, offset: 440, index: 10 })

    layOutFirstRow(38.5)
    layOutFirstRow(0)
    expect(captured().getItemLayout?.(ITEMS, 10)).toEqual({ length: 38.5, offset: 385, index: 10 })
  })

  it("takes its rows' estimated height up to its bound", () => {
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const { rerender } = render(list(ITEMS.slice(0, 3)))
    expect(StyleSheet.flatten(captured().style as StyleProp<ViewStyle>).height).toBe(132)

    rerender(list(ITEMS))
    expect(StyleSheet.flatten(captured().style as StyleProp<ViewStyle>).height).toBe(420)
  })

  it('keeps a row mounted when it moves into or out of the first place', () => {
    const mounts = new Map<string, number>()
    function Row({ id }: { id: string }) {
      useEffect(() => {
        mounts.set(id, (mounts.get(id) ?? 0) + 1)
      }, [id])
      return null
    }
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        items={items}
        keyOf={(item) => item}
        renderItem={(item) => <Row id={item} />}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )

    const { rerender } = render(list(['a', 'b', 'c']))
    rerender(list(['b', 'a', 'c']))

    expect(Object.fromEntries(mounts)).toEqual({ a: 1, b: 1, c: 1 })
  })

  it('takes a row by its key, never by an index the caller counted in its own rows', () => {
    expectTypeOf<ModelVirtualListHandle>().toEqualTypeOf<{ scrollToKey: (key: string) => void }>()
  })

  it("centres a row by its key without animation, and ignores a key it doesn't hold", () => {
    const handle = renderList()

    handle.current?.scrollToKey('model-300')
    handle.current?.scrollToKey('model-469')
    handle.current?.scrollToKey('')

    expect(flatList.scrollToIndex.mock.calls).toEqual([
      [{ index: 300, viewPosition: 0.5, animated: false }],
    ])
  })

  it('finds the key in the items it holds when asked, wherever new items moved it', () => {
    const handle = createRef<ModelVirtualListHandle>()
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        ref={handle}
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const inserted = Array.from({ length: 40 }, (_, index) => `new-${index}`)
    const { rerender } = render(list(ITEMS))
    layOutFirstRow(38.5)

    rerender(list([...inserted, ...ITEMS]))
    handle.current?.scrollToKey('model-300')

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([340])
  })

  it("ignores a key it doesn't hold asked before the first row measured, keeping the held one", () => {
    const handle = renderList()

    handle.current?.scrollToKey('model-300')
    handle.current?.scrollToKey('model-469')
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([300, 300])
  })

  it('scrolls again once the first row measures, laid out at the measured height', () => {
    const offsets: unknown[] = []
    flatList.scrollToIndex.mockImplementation(({ index }: { index: number }) => {
      offsets.push(captured().getItemLayout?.(ITEMS, index))
    })
    const handle = renderList()

    handle.current?.scrollToKey('model-300')
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex.mock.calls).toEqual([
      [{ index: 300, viewPosition: 0.5, animated: false }],
      [{ index: 300, viewPosition: 0.5, animated: false }],
    ])
    expect(offsets).toEqual([
      { length: 44, offset: 13200, index: 300 },
      { length: 38.5, offset: 11550, index: 300 },
    ])
  })

  it('scrolls once when the first row has measured, and not again when it changes', () => {
    const handle = renderList()
    layOutFirstRow(38.5)

    handle.current?.scrollToKey('model-300')
    layOutFirstRow(50)

    expect(flatList.scrollToIndex.mock.calls).toEqual([
      [{ index: 300, viewPosition: 0.5, animated: false }],
    ])
  })

  it('holds no scroll asked for after the first row measured, so a new item count moves nothing', () => {
    const handle = createRef<ModelVirtualListHandle>()
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        ref={handle}
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const { rerender } = render(list(ITEMS))
    layOutFirstRow(38.5)

    handle.current?.scrollToKey('model-300')
    rerender(list(ITEMS.slice(0, 400)))

    expect(flatList.scrollToIndex.mock.calls).toEqual([
      [{ index: 300, viewPosition: 0.5, animated: false }],
    ])
  })

  it('drops a held scroll once it lands, so a new item count moves nothing', () => {
    const handle = createRef<ModelVirtualListHandle>()
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        ref={handle}
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const { rerender } = render(list(ITEMS))

    handle.current?.scrollToKey('model-300')
    layOutFirstRow(38.5)
    rerender(list(ITEMS.slice(0, 400)))

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([300, 300])
  })

  it('scrolls again to the row asked for, wherever new items moved it before the first row measured', () => {
    const handle = createRef<ModelVirtualListHandle>()
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        ref={handle}
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const inserted = Array.from({ length: 40 }, (_, index) => `new-${index}`)
    const { rerender } = render(list(ITEMS))

    handle.current?.scrollToKey('model-300')
    rerender(list([...inserted, ...ITEMS]))
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([300, 340])
  })

  it('drops a held scroll whose row left before the first row measured', () => {
    const handle = createRef<ModelVirtualListHandle>()
    const list = (items: readonly string[]) => (
      <ModelVirtualList
        ref={handle}
        items={items}
        keyOf={(item) => item}
        renderItem={() => <></>}
        maxHeight={420}
        estimatedRowHeight={44}
      />
    )
    const { rerender } = render(list(ITEMS))

    handle.current?.scrollToKey('model-300')
    rerender(list(ITEMS.filter((item) => item !== 'model-300')))
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([300])
  })

  it('scrolls again to the last row asked for before the first row measured', () => {
    const handle = renderList()

    handle.current?.scrollToKey('model-300')
    handle.current?.scrollToKey('model-120')
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex.mock.calls.map(([call]) => call.index)).toEqual([300, 120, 120])
  })

  it("reports a drag as the user's scroll, and no programmatic scroll", () => {
    const scrolled = (y: number): ScrollEvent => ({ nativeEvent: { contentOffset: { x: 0, y } } })
    // As FlatList does: a scrollToIndex emits scroll events, never a drag's.
    flatList.scrollToIndex.mockImplementation(() => {
      captured().onScroll?.(scrolled(11550))
      captured().onMomentumScrollBegin?.(scrolled(11550))
    })
    const onUserScroll = vi.fn()
    const handle = renderList(createRef<ModelVirtualListHandle>(), onUserScroll)

    handle.current?.scrollToKey('model-300')
    layOutFirstRow(38.5)

    expect(flatList.scrollToIndex).toHaveBeenCalledTimes(2)
    expect(onUserScroll).not.toHaveBeenCalled()

    act(() => captured().onScrollBeginDrag?.(scrolled(11550)))

    expect(onUserScroll).toHaveBeenCalledTimes(1)
  })
})
