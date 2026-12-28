// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import {
  createRef,
  useCallback,
  useImperativeHandle,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ScoreColumn, ScoreTableHandle, ScoreTableProps } from './score-table-shared'
import { ScoreTable } from './score-table.native'

type LayoutEvent = { nativeEvent: { layout: { width: number; height: number } } }
type ListProps = {
  data: readonly DemoRow[]
  keyExtractor: (row: DemoRow) => string
  renderItem: (info: { item: DemoRow; index: number }) => ReactElement
  getItemLayout: (rows: null, index: number) => { length: number; offset: number; index: number }
  onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => void
  keyboardShouldPersistTaps?: string
  windowSize?: number
}
type ScrollerProps = {
  horizontal?: boolean
  overScrollMode?: string
  keyboardShouldPersistTaps?: string
  scrollEventThrottle?: number
  onScroll: (event: { nativeEvent: { contentOffset: { x: number } } }) => void
}
/** React Native Web's own `Animated` runs in these tests: `__getValue` is what JS renders. */
type AnimatedNode = { __getValue: () => number }
type OffsetValue = AnimatedNode & { setValue: (value: number) => void }
type Mapping = { nativeEvent: { contentOffset: { x: OffsetValue } } }[]

const native = vi.hoisted(() => ({
  fontScale: 1,
  onLayout: undefined as ((event: LayoutEvent) => void) | undefined,
  list: undefined as ListProps | undefined,
  scroller: undefined as ScrollerProps | undefined,
  /** What the plain sideways scroller's ref holds. */
  scrollerHandle: { name: 'the sideways scroller' },
  scrollToOffset: vi.fn(),
  attachNativeEvent: vi.fn<(view: unknown, event: string, mapping: Mapping) => unknown>(),
  detach: vi.fn(),
  animatedEvent: vi.fn(),
  animatedScroller: vi.fn(),
  addListener: vi.fn(),
  /** The `translateX` each name cell was last rendered with. */
  moved: new WeakMap<Element, AnimatedNode>(),
}))

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{
    Platform: object
    Animated: { Value: new (value: number) => OffsetValue & { addListener(): string } }
  }>()
  class WatchedValue extends rn.Animated.Value {
    addListener() {
      native.addListener()
      return super.addListener()
    }
  }
  const sizeOf = (style: unknown) => (style ?? {}) as { width?: number; height?: number }
  type BoxProps = {
    testID?: string
    className?: string
    style?: unknown
    role?: string
    accessibilityRole?: string
    accessibilityLabel?: string
    importantForAccessibility?: string
    onLayout?: (event: LayoutEvent) => void
    onPress?: () => void
    children?: ReactNode
  }
  const Box = (props: BoxProps) => {
    if (props.testID !== undefined) native.onLayout = props.onLayout
    return (
      <div
        role={props.role ?? props.accessibilityRole}
        aria-label={props.accessibilityLabel}
        className={props.className}
        data-width={sizeOf(props.style).width}
        data-height={sizeOf(props.style).height}
        data-spoken={props.importantForAccessibility}
        onClick={props.onPress}
      >
        {props.children}
      </div>
    )
  }
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android' },
    PixelRatio: { getFontScale: () => native.fontScale },
    View: Box,
    Pressable: Box,
    FlatList: (props: ListProps & { ref?: Ref<unknown> }) => {
      native.list = props
      useImperativeHandle(props.ref, () => ({ scrollToOffset: native.scrollToOffset }))
      return props.data.map((item, index) => (
        <div key={props.keyExtractor(item)}>{props.renderItem({ item, index })}</div>
      ))
    },
    ScrollView: ({
      children,
      ref,
      ...props
    }: ScrollerProps & { ref?: Ref<unknown>; children?: ReactNode }) => {
      native.scroller = props
      useImperativeHandle(ref, () => native.scrollerHandle)
      return <div data-sideways>{children}</div>
    },
    Animated: {
      Value: WatchedValue,
      attachNativeEvent: native.attachNativeEvent,
      event: native.animatedEvent,
      View: ({ style, children }: { style: unknown[]; children?: ReactNode }) => {
        const moving = style.at(-1) as { width: number; transform: { translateX: AnimatedNode }[] }
        const { translateX } = moving.transform[0]!
        const keep = useCallback(
          (element: Element | null) => {
            if (element !== null) native.moved.set(element, translateX)
          },
          [translateX],
        )
        return (
          <div ref={keep} data-moved data-width={moving.width}>
            {children}
          </div>
        )
      },
      ScrollView: ({ children }: { children?: ReactNode }) => {
        native.animatedScroller()
        return <div>{children}</div>
      },
    },
  }
})
// Its Slot ships JSX the unit bundler can't load.
vi.mock('@/components/ui/text', async () => {
  const { createContext, useContext } = await import('react')
  const TextClassContext = createContext<string | undefined>(undefined)
  return {
    TextClassContext,
    Text: ({ children }: { children?: ReactNode }) => (
      <span data-class={useContext(TextClassContext)}>{children}</span>
    ),
  }
})

type DemoRow = { id: string; name: string; result: string; score: string }

const ROWS: readonly DemoRow[] = [
  { id: 'a', name: 'Kael', result: '✓ seated', score: '0.93' },
  { id: 'b', name: 'Vael', result: 'over budget', score: '0.40' },
  { id: 'c', name: 'Linde', result: 'cut before ranking', score: '0.12' },
]
const COLUMNS: readonly ScoreColumn<DemoRow>[] = [
  { id: 'result', header: 'Result', width: 152, align: 'start', cell: (row) => row.result },
  { id: 'score', header: 'Score', width: 46, align: 'end', cell: (row) => row.score },
  { id: 'mark', header: 'Mark', width: 90, align: 'end', cell: (row) => <b>{`(${row.id})`}</b> },
]

const onRowPress = vi.fn()

const table = (props: Partial<ScoreTableProps<DemoRow>> = {}) => (
  <ScoreTable
    label="Scores"
    testID="table"
    rows={ROWS}
    rowKey={(row) => row.id}
    name={{ header: 'Name', cell: (row) => row.name }}
    columns={COLUMNS}
    rowLabel={(row) => `${row.name}, ${row.result}, ${row.score}`}
    onRowPress={onRowPress}
    {...props}
  />
)

const layOut = (width: number, height = 640) =>
  act(() => native.onLayout?.({ nativeEvent: { layout: { width, height } } }))

function mount(props: Partial<ScoreTableProps<DemoRow>> = {}, width = 360) {
  const view = render(table(props))
  layOut(width)
  return view
}

const swipeTo = (x: number) =>
  act(() => native.scroller?.onScroll({ nativeEvent: { contentOffset: { x } } }))

/** The translation of the name cell that holds this text. */
const moveOf = (text: string) =>
  native.moved.get(screen.getByText(text).closest('[data-moved]') ?? document.body)

const rowOver = (text: string) => screen.getByText(text).closest<HTMLElement>('[data-height]')

/** Both change if the sideways scroller mounts again, which would lose its offset. */
const sidewaysParts = () => [document.querySelector('[data-sideways]'), moveOf('Name')]

function expectSidewaysKept(before: ReturnType<typeof sidewaysParts>) {
  const after = sidewaysParts()
  for (const [index, part] of before.entries()) {
    expect(part).toBeTruthy()
    expect(after[index]).toBe(part)
  }
  expect(native.attachNativeEvent).toHaveBeenCalledTimes(1)
  expect(native.detach).not.toHaveBeenCalled()
}

const scrollRowsTo = (y: number) =>
  act(() => native.list!.onScroll({ nativeEvent: { contentOffset: { y } } }))

const widthOver = (text: string) =>
  Number(screen.getByText(text).closest('[data-width]')?.getAttribute('data-width'))

beforeEach(() => {
  native.fontScale = 1
  native.list = undefined
  native.scroller = undefined
  native.attachNativeEvent.mockReset().mockReturnValue({ detach: native.detach })
  native.detach.mockClear()
  native.animatedEvent.mockClear()
  native.animatedScroller.mockClear()
  native.addListener.mockClear()
  native.scrollToOffset.mockClear()
  onRowPress.mockClear()
})
afterEach(cleanup)

describe('the native score table', () => {
  it('draws the headers and every cell, the strings and the nodes', () => {
    mount()
    for (const header of ['Name', 'Result', 'Score', 'Mark']) {
      expect(screen.getByText(header)).toBeDefined()
    }
    const row = within(screen.getByRole('button', { name: 'Vael, over budget, 0.40' }))
    for (const text of ['Vael', 'over budget', '0.40', '(b)'])
      expect(row.getByText(text)).toBeDefined()
  })

  it('draws each row in the order of its headers', () => {
    mount()
    expect(rowOver('Name')?.textContent).toBe('Name\u200AResult\u200AScore\u200AMark\u200A')
    expect(rowOver('Vael')?.textContent).toBe('Vael\u200Aover budget\u200A0.40\u200A(b)')
  })

  it('makes a row one button, named by its label alone', () => {
    mount()
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Kael, ✓ seated, 0.93',
      'Vael, over budget, 0.40',
      'Linde, cut before ranking, 0.12',
    ])
    for (const button of buttons) expect(button.querySelector('[role], [aria-label]')).toBeNull()

    fireEvent.click(buttons[1]!)
    expect(onRowPress).toHaveBeenCalledTimes(1)
    expect(onRowPress).toHaveBeenCalledWith(ROWS[1])
  })

  it('hides the header row from TalkBack', () => {
    mount()
    const header = screen.getByText('Result').closest('[data-spoken]')
    expect(header?.getAttribute('data-spoken')).toBe('no-hide-descendants')
    expect(header?.contains(screen.getByText('Name'))).toBe(true)
    expect(header?.contains(screen.getByText('Kael'))).toBe(false)
  })

  // The cells scroll beneath it.
  it('draws each name cell on an opaque surface of its own', () => {
    mount()
    for (const name of ['Name', 'Kael', 'Vael', 'Linde']) {
      const surface = screen.getByText(name).closest('[data-moved]')?.firstElementChild
      expect(surface?.classList.contains('bg-bg-base')).toBe(true)
    }
  })

  it('makes every row as wide as its container when a few columns need less', () => {
    mount({ columns: COLUMNS.slice(0, 1) }, 800)
    for (const text of ['Name', 'Kael', 'Vael', 'Linde']) {
      expect(rowOver(text)?.dataset.width).toBe('800')
    }
  })

  it('attaches the sideways scroll natively, once, to the value the names move by', () => {
    const { rerender, unmount } = mount()
    rerender(table({ rows: ROWS.slice(1), openRowKey: 'b' }))
    layOut(800)

    expect(native.animatedScroller).not.toHaveBeenCalled()
    expect(native.animatedEvent).not.toHaveBeenCalled()
    expect(native.attachNativeEvent).toHaveBeenCalledTimes(1)
    const [view, event, mapping] = native.attachNativeEvent.mock.calls[0]!
    expect(view).toBe(native.scrollerHandle)
    expect(event).toBe('onScroll')

    const { x } = mapping[0]!.nativeEvent.contentOffset
    for (const offset of [0, 137.5, 1810]) {
      x.setValue(offset)
      for (const name of ['Name', 'Vael', 'Linde']) expect(moveOf(name)?.__getValue()).toBe(offset)
    }

    expect(native.detach).not.toHaveBeenCalled()
    unmount()
    expect(native.detach).toHaveBeenCalledTimes(1)
  })

  // A render that carries a newer offset overwrites the one the UI thread has moved on from.
  it('renders a name cell at the offset heard as it mounted, however often it renders', () => {
    const { rerender } = mount()
    swipeTo(137)
    const before = ['Name', 'Kael', 'Vael', 'Linde'].map(moveOf)
    expect(before.map((move) => move?.__getValue())).toEqual([0, 0, 0, 0])

    const added = { id: 'd', name: 'Mira', result: '✓ seated', score: '0.88' }
    rerender(table({ rows: [...ROWS, added], openRowKey: 'b', muted: (row) => row.id === 'b' }))
    swipeTo(260)
    layOut(800)
    rerender(table({ rows: [...ROWS, added], name: { header: 'Name', cell: (row) => row.name } }))

    expect(widthOver('Kael')).toBe(280)
    const after = ['Name', 'Kael', 'Vael', 'Linde'].map(moveOf)
    for (const [index, move] of after.entries()) expect(move).toBe(before[index])
    expect(after.map((move) => move?.__getValue())).toEqual([0, 0, 0, 0])
    expect(moveOf('Mira')?.__getValue()).toBe(137)
  })

  it('never listens to the value the names move by', () => {
    mount()
    swipeTo(137)
    const { x } = native.attachNativeEvent.mock.calls[0]![2][0]!.nativeEvent.contentOffset
    expect(native.addListener).not.toHaveBeenCalled()
    expect(x.__getValue()).toBe(-1)
  })

  it('scrolls sideways without the overscroll stretch, and lets a first tap through both ways', () => {
    mount()
    expect(native.scroller).toMatchObject({
      horizontal: true,
      overScrollMode: 'never',
      keyboardShouldPersistTaps: 'handled',
      scrollEventThrottle: 1,
    })
    expect(native.list).toMatchObject({ keyboardShouldPersistTaps: 'handled', windowSize: 3 })
  })

  it('draws nothing before it has a width, and keeps the last one through a 0', () => {
    render(table())
    expect(screen.queryByText('Name')).toBeNull()
    layOut(0)
    expect(screen.queryByText('Name')).toBeNull()

    layOut(360)
    expect(widthOver('Name')).toBe(162)
    layOut(0)
    expect(widthOver('Name')).toBe(162)
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })

  it('multiplies the widths and the row heights by the font scale', () => {
    native.fontScale = 1.3
    mount()
    expect(widthOver('Result')).toBeCloseTo(197.6, 5)
    expect(widthOver('✓ seated')).toBeCloseTo(197.6, 5)
    expect(widthOver('Name')).toBeCloseTo(102.6, 5)
    const tenth = native.list!.getItemLayout(null, 10)
    expect(tenth.length).toBeCloseTo(57.2, 5)
    expect(tenth.offset).toBeCloseTo(572, 5)
    expect(tenth.index).toBe(10)
    expect(Number(rowOver('Kael')?.dataset.height)).toBeCloseTo(57.2, 5)
    expect(Number(rowOver('Name')?.dataset.height)).toBeCloseTo(36.4, 5)
  })

  it('keeps a row at the tap floor under a small font', () => {
    native.fontScale = 0.85
    mount()
    expect(native.list!.getItemLayout(null, 10)).toEqual({ length: 44, offset: 440, index: 10 })
    expect(Number(rowOver('Kael')?.dataset.height)).toBe(44)
    expect(Number(rowOver('Name')?.dataset.height)).toBeCloseTo(23.8, 5)
  })

  it('ends a string cell in the slack that keeps Android from cutting it', () => {
    mount()
    const row = within(screen.getByRole('button', { name: 'Kael, ✓ seated, 0.93' }))
    for (const text of ['Kael', '✓ seated', '0.93']) {
      expect(row.getByText(text).textContent).toBe(`${text}\u200A`)
    }
  })

  it('dims the text of a muted row', () => {
    mount({ muted: (row) => row.id === 'b' })
    expect(screen.getByText('Kael').dataset.class).toBe('text-xs text-fg-primary')
    expect(screen.getByText('Vael').dataset.class).toBe('text-xs text-fg-muted')
  })

  it('returns the rows to the top on a new reset key, and leaves the sideways scroller', () => {
    const { rerender } = mount({ resetKey: 'all' })
    const before = sidewaysParts()
    scrollRowsTo(880)
    native.scrollToOffset.mockClear()

    rerender(table({ resetKey: 'all' }))
    expect(native.scrollToOffset).not.toHaveBeenCalled()

    rerender(table({ resetKey: 'seated' }))
    expect(native.scrollToOffset).toHaveBeenCalledTimes(1)
    expect(native.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false })
    expectSidewaysKept(before)
  })

  it('keeps the sideways scroller while the rows go and come back', () => {
    const { rerender } = mount()
    const before = sidewaysParts()
    rerender(table({ rows: [] }))
    expectSidewaysKept(before)
    rerender(table())
    expectSidewaysKept(before)
  })

  it('keeps the row at the top as a rotation makes the rows lower', () => {
    mount()
    scrollRowsTo(20 * 44)
    native.scrollToOffset.mockClear()

    layOut(800, 320)

    expect(native.list!.getItemLayout(null, 1).length).toBe(28)
    expect(native.scrollToOffset).toHaveBeenCalledWith({ offset: 20 * 28, animated: false })
  })

  // Android clamps the first scroll to the rows' old height, and can tell of it before the repeat's
  // callback or, more often, after it.
  describe('as the rows get taller, 28 to 44', () => {
    const ROW_900 = { offset: 39600, animated: false }
    const CLAMPED = 34388

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    function narrowUnheard() {
      const view = mount({}, 800)
      scrollRowsTo(25200)
      native.scrollToOffset.mockClear()
      layOut(360)
      expect(native.scrollToOffset.mock.calls).toEqual([[ROW_900]])
      return view
    }
    function narrowAtRow900() {
      const view = narrowUnheard()
      scrollRowsTo(CLAMPED)
      native.scrollToOffset.mockClear()
      return view
    }

    it('scrolls to the row at the top again a frame later', () => {
      narrowAtRow900()
      vi.advanceTimersToNextFrame()
      expect(native.scrollToOffset.mock.calls).toEqual([[ROW_900]])

      vi.advanceTimersToNextFrame()
      expect(native.scrollToOffset).toHaveBeenCalledTimes(1)
    })

    it('keeps that row through a change that comes before the repeat', () => {
      narrowAtRow900()
      layOut(800)
      vi.advanceTimersToNextFrame()
      const row900 = { offset: 25200, animated: false }
      expect(native.scrollToOffset.mock.calls).toEqual([[row900]])
    })

    it('keeps that row when the clamped scroll is heard after the repeat', () => {
      narrowUnheard()
      vi.advanceTimersToNextFrame()
      scrollRowsTo(CLAMPED)
      native.scrollToOffset.mockClear()
      layOut(800)
      expect(native.scrollToOffset.mock.calls).toEqual([[{ offset: 25200, animated: false }]])
    })

    it('keeps that row when the rows get lower and taller again right after the repeat', () => {
      narrowUnheard()
      vi.advanceTimersToNextFrame()
      layOut(800)
      layOut(360)
      vi.advanceTimersToNextFrame()
      scrollRowsTo(CLAMPED)
      native.scrollToOffset.mockClear()
      layOut(800)
      expect(native.scrollToOffset.mock.calls).toEqual([[{ offset: 25200, animated: false }]])
    })

    it('follows the rows again when they go and come back before the repeat', () => {
      const { rerender } = narrowAtRow900()
      rerender(table({ rows: [] }))
      rerender(table())
      scrollRowsTo(4400)
      native.scrollToOffset.mockClear()
      layOut(800)
      expect(native.scrollToOffset).toHaveBeenCalledWith({ offset: 2800, animated: false })
    })

    it('follows the rows again after the repeat', () => {
      narrowAtRow900()
      vi.advanceTimersToNextFrame()
      vi.advanceTimersToNextFrame()
      scrollRowsTo(4400)
      native.scrollToOffset.mockClear()
      layOut(800)
      expect(native.scrollToOffset).toHaveBeenCalledWith({ offset: 2800, animated: false })
    })

    it('goes to the top when the same commit brings a new reset key', () => {
      const { rerender } = mount({ resetKey: 'all' }, 800)
      scrollRowsTo(25200)
      native.scrollToOffset.mockClear()
      act(() => {
        native.onLayout?.({ nativeEvent: { layout: { width: 360, height: 640 } } })
        rerender(table({ resetKey: 'seated' }))
      })
      scrollRowsTo(CLAMPED)
      vi.advanceTimersToNextFrame()

      expect(native.list!.getItemLayout(null, 1).length).toBe(44)
      const top = { offset: 0, animated: false }
      expect(native.scrollToOffset.mock.calls).toEqual([[top]])
    })
  })

  it('forgets how far down it was once it has no rows', () => {
    const { rerender } = mount()
    scrollRowsTo(880)
    rerender(table({ rows: [] }))
    rerender(table())
    native.scrollToOffset.mockClear()

    layOut(800, 320)
    expect(native.scrollToOffset).toHaveBeenCalledTimes(1)
    expect(native.scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false })
  })

  it('keeps its header row over an empty table', () => {
    mount({ rows: [], empty: <span>There was nothing to rank.</span> })
    expect(screen.getByText('Score')).toBeDefined()
    expect(screen.getByText('There was nothing to rank.')).toBeDefined()
    expect(native.list).toBeUndefined()
  })

  it('takes a focus call and does nothing', () => {
    const ref = createRef<ScoreTableHandle>()
    mount({ ref })
    expect(() => ref.current!.focusRow('b')).not.toThrow()
    expect(native.scrollToOffset).not.toHaveBeenCalled()
  })
})
