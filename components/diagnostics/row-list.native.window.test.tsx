// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render } from '@testing-library/react'
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { HubRowList } from './row-list.native'

// HubRowList over the installed VirtualizedList, whose patch (patches/) keeps its render window
// with the rows in view. Only Android shows a fault there, and CI never runs that.

const VIEW_HEIGHT = 900
const ROW_HEIGHT = 60
const OPEN_HEIGHT = 300
const CAP = 500
const FRAME_MS = 16

type Box = { element: Element; top: number; height: number }
type LayoutEvent = { nativeEvent: { layout: Record<'x' | 'y' | 'width' | 'height', number> } }

const native = vi.hoisted(() => ({
  offset: 0,
  viewHeight: 0,
  /** False under another screen: the list is detached, so nothing anchors or reports a scroll. */
  attached: true,
  boxes: [] as { element: Element; top: number; height: number }[],
  commits: 0,
  layoutHandlers: new WeakMap<Element, (event: LayoutEvent) => void>(),
  scrollTo: (_y: number): void => {},
  /** How far a frame of the glide back to the top goes. */
  glide: 0,
  drag: (): void => {},
  /** The finger lifts, and the list comes to rest where it is. */
  release: (): void => {},
}))

function measure(content: Element): Box[] {
  let top = 0
  return Array.from(content.children, (element) => {
    const sized = element.querySelector('[data-row]') ?? element
    // A spacer's estimate can come out negative, which lays out as nothing.
    const box = { element, top, height: Math.max(0, Number(sized.getAttribute('data-height'))) }
    top += box.height
    return box
  })
}

const contentHeight = () => native.boxes.reduce((sum, box) => sum + box.height, 0)

/** In float32, as Android sends it: a row's top and height can then add up to less than the next top. */
const layoutEvent = (y: number, height: number): LayoutEvent => ({
  nativeEvent: { layout: { x: 0, y: Math.fround(y), width: 400, height: Math.fround(height) } },
})

function NativeView({
  style,
  onLayout,
  children,
}: {
  style?: { height?: number }
  onLayout?: (event: LayoutEvent) => void
  children?: ReactNode
}) {
  return (
    <div
      data-height={style?.height ?? 0}
      ref={(element) => {
        if (element !== null && onLayout) native.layoutHandlers.set(element, onLayout)
      }}
    >
      {children}
    </div>
  )
}

type ScrollViewProps = {
  ref?: Ref<unknown>
  children?: ReactNode
  maintainVisibleContentPosition?: { minIndexForVisible: number; autoscrollToTopThreshold?: number }
  onLayout: (event: LayoutEvent) => void
  onContentSizeChange: (width: number, height: number) => void
  onScroll: (event: object) => void
  onScrollBeginDrag: (event: object) => void
  onScrollEndDrag: (event: object) => void
  onMomentumScrollEnd: (event: object) => void
}

/**
 * Android's, as MaintainVisibleScrollPositionHelper has it: the offset follows the view that was
 * first in sight before a commit. Events come a frame later, however many scrolls as one, and it
 * anchors from the frame after it is told to: commits of one task reach it together.
 */
function NativeScrollView({ ref, children, ...props }: ScrollViewProps) {
  const content = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  const anchored = useRef(false)
  const anchorIndex = useRef(0)
  const sent = useRef({ contentHeight: -1, places: new Map<Element, string>() })
  const scrolled = useRef(false)
  const rising = useRef(false)
  const frame = useRef<ReturnType<typeof setTimeout>>(undefined)

  const moveTo = (y: number) => {
    const to = Math.min(Math.max(0, y), Math.max(0, contentHeight() - native.viewHeight))
    if (to !== native.offset) scrolled.current = true
    native.offset = to
    frame.current ??= setTimeout(sendEvents, FRAME_MS)
  }
  const sendEvents = () => {
    frame.current = undefined
    anchored.current = latest.current.maintainVisibleContentPosition !== undefined
    for (const { element, top, height } of native.boxes) {
      const place = `${top}:${height}`
      if (sent.current.places.get(element) === place) continue
      sent.current.places.set(element, place)
      native.layoutHandlers.get(element)?.(layoutEvent(top, height))
    }
    if (sent.current.contentHeight < 0) latest.current.onLayout(layoutEvent(0, native.viewHeight))
    if (sent.current.contentHeight !== contentHeight()) {
      sent.current.contentHeight = contentHeight()
      latest.current.onContentSizeChange(400, contentHeight())
    }
    if (rising.current) {
      moveTo(native.offset - native.glide)
      rising.current = native.offset > 0
    }
    if (!scrolled.current || !native.attached) return
    scrolled.current = false
    latest.current.onScroll({
      timeStamp: Date.now(),
      nativeEvent: {
        contentOffset: { x: 0, y: native.offset },
        contentSize: { width: 400, height: contentHeight() },
        layoutMeasurement: { width: 400, height: native.viewHeight },
        zoomScale: 1,
      },
    })
  }

  useImperativeHandle(ref, () => ({ scrollTo: ({ y }: { y: number }) => moveTo(y) }))
  useLayoutEffect(() => {
    native.commits += 1
    latest.current = props
    native.scrollTo = moveTo
    native.drag = () => {
      const glided = rising.current
      rising.current = false
      props.onScrollBeginDrag({ nativeEvent: {} })
      // The end of any glide is reported as a fling's is, here with the finger down.
      if (glided) props.onMomentumScrollEnd({ nativeEvent: {} })
    }
    native.release = () => {
      props.onScrollEndDrag({ nativeEvent: {} })
      props.onMomentumScrollEnd({ nativeEvent: {} })
    }
    const from = native.offset
    // Counted over the views mounted, spacers too, where the list counts its rows.
    const held = native.boxes
      .slice(anchorIndex.current)
      .find(({ top, height }) => top + height > from)
    native.boxes = measure(content.current!)
    const anchor = props.maintainVisibleContentPosition
    const heldNow =
      native.attached && anchored.current && anchor !== undefined
        ? native.boxes.find(({ element }) => element === held?.element)
        : undefined
    const shift = held && heldNow ? heldNow.top - held.top : 0
    moveTo(from + shift)
    // A shift ends a glide under way; only one from near enough to the top starts another.
    if (shift !== 0) rising.current = from <= (anchor?.autoscrollToTopThreshold ?? -1)
    if (anchor === undefined) anchored.current = false
    anchorIndex.current = anchor?.minIndexForVisible ?? 0
  })
  useLayoutEffect(() => () => clearTimeout(frame.current), [])
  return <div ref={content}>{children}</div>
}

type ListComponent = ComponentType<Record<string, unknown>>
type ModuleExports = Record<string, unknown>

/** Compiled by the preset Metro uses: the unit bundler can't parse React Native's Flow source. */
async function loadListModule(file: string, reactNative: ModuleExports): Promise<ModuleExports> {
  const { transformSync } = await import('@babel/core')
  const { readFileSync } = await import('node:fs')
  const { createRequire } = await import('node:module')
  const path = await import('node:path')
  const requireHere = createRequire(import.meta.url)
  const preset = createRequire(requireHere.resolve('babel-preset-expo')).resolve(
    '@react-native/babel-preset',
  )
  const loaded = new Map<string, { exports: ModuleExports }>()
  const load = (filename: string): ModuleExports => {
    const known = loaded.get(filename)
    if (known !== undefined) return known.exports
    const module = { exports: {} }
    loaded.set(filename, module)
    const compiled = transformSync(readFileSync(filename, 'utf8'), {
      filename,
      babelrc: false,
      configFile: false,
      presets: [preset],
    })
    const requireFrom = (id: string): unknown => {
      if (id === 'react-native') return reactNative
      if (id.endsWith('/ReactNativeFeatureFlags')) return new Proxy({}, { get: () => () => false })
      if (!id.startsWith('.')) return requireHere(id)
      return load(path.resolve(path.dirname(filename), id.endsWith('.js') ? id : `${id}.js`))
    }
    new Function('require', 'module', 'exports', '__DEV__', compiled!.code!)(
      requireFrom,
      module,
      module.exports,
      false,
    )
    return module.exports
  }
  const root = path.dirname(requireHere.resolve('@react-native/virtualized-lists/package.json'))
  return load(path.join(root, 'Lists', file))
}

vi.mock('react-native', async () => {
  const Platform = { OS: 'android' }
  const StyleSheet = {
    create: (styles: object) => styles,
    flatten: (style: unknown) => style,
    compose: (first: unknown, second: unknown) => second ?? first,
  }
  const listModule = await loadListModule('VirtualizedList.js', {
    I18nManager: { isRTL: false },
    Platform,
    ScrollView: NativeScrollView,
    StyleSheet,
    View: NativeView,
  })
  const VirtualizedList = listModule.default as ListComponent
  return {
    AppState: { addEventListener: () => ({ remove: () => {} }) },
    Platform,
    PixelRatio: { getPixelSizeForLayoutSize: (dp: number) => dp },
    ScrollView: NativeScrollView,
    StyleSheet,
    View: NativeView,
    FlatList: (props: object) => (
      <VirtualizedList
        {...props}
        getItem={(data: readonly unknown[], index: number) => data[index]}
        getItemCount={(data: readonly unknown[]) => data.length}
      />
    ),
  }
})
// The real package reaches react-native's Flow source.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const settle = (ms = 1000) => act(() => vi.advanceTimersByTime(ms))
/** A render per frame, and one ahead of the first: an act renders once for all the timers it runs. */
const settleByFrame = (ms = 400) => {
  settle(1)
  for (let at = 0; at < ms; at += FRAME_MS) settle(FRAME_MS)
}

/** A list of `count` rows, newest first, in a buffer that drops its oldest past the cap. */
function mountList(
  count: number,
  initiallyOpen: string | null = null,
  heightOf: (row: string) => number = () => ROW_HEIGHT,
  openHeight = OPEN_HEIGHT,
) {
  let expandedId = initiallyOpen
  let made = 0
  const make = (rows: number) => Array.from({ length: rows }, () => `row ${++made}`).reverse()
  let items = make(count)
  let focusId: string | null = null
  const onFocusDone = vi.fn()
  let covered = false
  const listeners = new Map<string, () => void>()
  const navigation = {
    isFocused: () => !covered,
    addListener: (event: string, listener: () => void) => {
      listeners.set(event, listener)
      return () => listeners.delete(event)
    },
  }
  const list = () => (
    <NavigationContext.Provider value={navigation as unknown as NavigationValue}>
      <HubRowList
        items={items}
        keyOf={(row) => row}
        renderRow={(row, expansion) => (
          <span data-row={row} data-height={expansion?.expanded ? openHeight : heightOf(row)} />
        )}
        expandedId={expandedId}
        onExpandedChange={() => {}}
        focusId={focusId}
        onFocusDone={onFocusDone}
      />
    </NavigationContext.Provider>
  )
  const { rerender } = render(list())
  settle()
  return {
    filter(keep: (row: string, index: number) => boolean) {
      items = items.filter(keep)
      rerender(list())
    },
    arrive(rows = 1) {
      items = [...make(rows), ...items].slice(0, CAP)
      rerender(list())
    },
    onFocusDone,
    open(row: string | null) {
      expandedId = row
      rerender(list())
    },
    /** An arrival whose filters let more rows in: they and the focus come in one commit. */
    widenWithFocus(rows: number, index: number) {
      items = items.flatMap((row) => [row, ...make(rows)])
      focusId = items[index]!
      rerender(list())
      return focusId
    },
    /** Rows land above the one at `index`, under others that stay first. */
    arriveAt(index: number, rows: number) {
      items = [...items.slice(0, index), ...make(rows), ...items.slice(index)]
      rerender(list())
    },
    /** A row lands and the one at `index` goes, as the call buffer's eviction order can have it. */
    arriveEvicting(index: number) {
      items = [...make(1), ...items.filter((_, at) => at !== index)]
      rerender(list())
    },
    cover(next: boolean) {
      covered = next
      native.attached = !next
      act(() => listeners.get(next ? 'blur' : 'focus')?.())
    },
    /** Shown again with what a covered hub didn't hear, all of it in that one commit. */
    uncoverWith(rows: number) {
      covered = false
      native.attached = true
      items = [...make(rows), ...items].slice(0, CAP)
      act(() => {
        listeners.get('focus')?.()
        rerender(list())
      })
    },
  }
}

function scrollTo(y: number) {
  act(() => native.scrollTo(y))
  settle()
}

/** The first row in view, and how far it starts from the view's top. */
function rowAtTop(): { row: string | undefined; y: number } {
  const { element, top } = native.boxes.find(
    (box) => box.element.querySelector('[data-row]') && box.top + box.height > native.offset,
  )!
  return {
    row: element.querySelector<HTMLElement>('[data-row]')?.dataset.row,
    y: top - native.offset,
  }
}

/** How far the row starts from the view's top. */
function yOf(row: string): number | undefined {
  const box = native.boxes.find(({ element }) => element.querySelector(`[data-row="${row}"]`))
  return box && box.top - native.offset
}

const rowElement = (row: string) => document.querySelector(`[data-row="${row}"]`)

/** How much of the view no row covers. */
function blankHeight(): number {
  const bottom = native.offset + native.viewHeight
  const covered = native.boxes
    .filter(({ element }) => element.querySelector('[data-row]') !== null)
    .map(({ top, height }) => Math.min(bottom, top + height) - Math.max(native.offset, top))
  return native.viewHeight - covered.reduce((sum, height) => sum + Math.max(0, height), 0)
}

beforeEach(() => {
  vi.useFakeTimers()
  native.offset = 0
  native.viewHeight = VIEW_HEIGHT
  native.attached = true
  native.boxes = []
  native.commits = 0
  native.glide = 100
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("the native hub row list's render window", () => {
  // The buffer's count stays the same from its cap on, so only the first row's key tells of these.
  const ARRIVALS = 61
  const arriveOneByOne = (list: ReturnType<typeof mountList>) => {
    for (let index = 0; index < ARRIVALS; index += 1) {
      list.arrive()
      settle(100)
    }
  }
  const everyOther = (_row: string, index: number) => index % 2 === 1

  it.each([0, 600])('stays on the rows in view, %i down a full buffer, as a filter turns', (y) => {
    const list = mountList(CAP)
    arriveOneByOne(list)
    scrollTo(y)
    expect(blankHeight()).toBe(0)

    list.filter(everyOther)
    settle()

    expect(native.offset).toBe(y)
    expect(blankHeight()).toBe(0)
  })

  it('keeps an open row mounted, in a full buffer, as a filter turns', () => {
    const open = `row ${CAP - 2}`
    const list = mountList(CAP, open)
    arriveOneByOne(list)
    const mounted = rowElement(open)
    expect(mounted).not.toBeNull()

    list.filter((row, index) => row === open || everyOther(row, index))
    expect(rowElement(open)).toBe(mounted)
    settle()

    expect(rowElement(open)).toBe(mounted)
  })

  // Neither case scrolls the list: the end holds the offset, and nothing moves the row held.
  it('stays on the rows in view at the end of a full buffer, as rows land', () => {
    const list = mountList(CAP)
    for (let y = 0; y < CAP * ROW_HEIGHT; y += 600) scrollTo(y)

    arriveOneByOne(list)

    expect(blankHeight()).toBe(0)
  })

  it('stays on the rows in view as each new row takes the place of one above them', () => {
    const list = mountList(CAP)
    for (let y = 0; y <= 200 * ROW_HEIGHT; y += 600) scrollTo(y)

    for (let index = 0; index < ARRIVALS; index += 1) {
      list.arriveEvicting(100)
      settle(100)
    }

    expect(blankHeight()).toBe(0)
  })

  describe.each([
    ['in the middle', 1500],
    ['at the very end', 100 * ROW_HEIGHT],
  ])('scrolled %s', (_, y) => {
    const scrolled = (list: ReturnType<typeof mountList>) => {
      for (let to = 0; to < y; to += 600) scrollTo(to)
      scrollTo(y)
      return list
    }

    it.each([1, 15, 40, 200])(
      'keeps the rows in view where they are as %i land at once under the first two',
      (count) => {
        const list = scrolled(mountList(80))
        const before = rowAtTop()

        list.arriveAt(2, count)
        settle()

        expect(rowAtTop()).toEqual(before)
        expect(blankHeight()).toBe(0)
      },
    )

    it('keeps them through one burst after another, and a scroll between', () => {
      const list = scrolled(mountList(80))
      list.arriveAt(2, 40)
      settle()
      scrollTo(native.offset - 300)
      const before = rowAtTop()

      list.arriveAt(2, 40)
      list.arriveAt(2, 40)
      settle()

      expect(rowAtTop()).toEqual(before)
      expect(blankHeight()).toBe(0)
    })
  })

  it.each([1, 40, 200])('keeps the rows in view as %i land at once in a full buffer', (count) => {
    const list = mountList(CAP)
    for (let y = 0; y <= 3000; y += 600) scrollTo(y)

    for (let burst = 0; burst < 2; burst += 1) {
      const before = rowAtTop()
      list.arrive(count)
      settle()

      expect(rowAtTop()).toEqual(before)
      expect(blankHeight()).toBe(0)
    }
  })

  it('keeps an open row mounted as many land at once in a full buffer', () => {
    const open = `row ${CAP - 2}`
    const list = mountList(CAP, open)
    arriveOneByOne(list)
    const mounted = rowElement(open)

    list.arrive(40)
    expect(rowElement(open)).toBe(mounted)
    settle()

    expect(rowElement(open)).toBe(mounted)
  })

  it('looks for a row that came in with its focus, past the rows drawn so far', () => {
    const list = mountList(30)
    scrollTo(300)

    const row = list.widenWithFocus(3, 101)
    for (let attempt = 0; attempt < 60; attempt += 1) settle(50)

    expect(list.onFocusDone).toHaveBeenCalled()
    expect(rowAtTop()).toEqual({ row, y: 0 })
  })

  // Scrolled to 1500, row 25 from the top starts where the view does.
  it.each([
    ['above', 25, 1500 + 40 * ROW_HEIGHT],
    ['under', 26, 1500],
  ])('keeps the first row in view where it is as many land right %s it', (_, index, offset) => {
    const list = mountList(80)
    for (const y of [600, 1200, 1500]) scrollTo(y)
    const before = rowAtTop()

    list.arriveAt(index, 40)
    settle()

    expect(rowAtTop()).toEqual(before)
    expect(native.offset).toBe(offset)
    expect(blankHeight()).toBe(0)
  })

  it('takes a second commit only for rows in view to keep their place', () => {
    const list = mountList(80)
    for (const y of [600, 1200, 1500]) scrollTo(y)
    const commitsOf = (change: () => void) => {
      const from = native.commits
      change()
      return native.commits - from
    }

    expect(commitsOf(() => list.arriveAt(2, 40))).toBe(2)
    settle()
    expect(commitsOf(() => list.filter(() => true))).toBe(1)
    list.cover(true)
    list.arrive()
    settle()
    expect(commitsOf(() => list.arrive())).toBe(1)
  })

  // Android holds the row that closes, by its top far above the view.
  it('keeps a pressed row where it is as the open one above it closes', () => {
    const list = mountList(80, 'row 60', undefined, 4000)
    // Row 60 is the 21st: 1200 px down. The view starts 3600 px into it, over its last 400.
    for (const y of [600, 1200, 2400, 3600, 4800]) scrollTo(y)
    expect(yOf('row 58')).toBe(460)

    list.open('row 58')
    settle()
    expect(yOf('row 58')).toBe(460)
    expect(blankHeight()).toBe(0)

    // The next one down closes at the view's top, where Android holds it itself.
    scrollTo(native.offset + 460)
    list.open('row 57')
    settle()
    expect(rowAtTop()).toEqual({ row: 'row 58', y: 0 })
  })

  it('brings the header of a row that closes around the whole view to its top', () => {
    const list = mountList(80, 'row 60', undefined, 4000)
    // Down past it and back: the content ends with the rows measured so far.
    for (let y = 600; y <= 7200; y += 600) scrollTo(y)
    scrollTo(2400)
    // The row mounts again as that act ends, so its place is told in the next.
    settle()
    list.open(null)
    settle()
    // The rows below it were out of the window, and each settle commits one batch.
    for (let batch = 0; batch < 20; batch += 1) settle()
    expect(rowAtTop()).toEqual({ row: 'row 60', y: 0 })
    expect(blankHeight()).toBe(0)
  })

  describe('at the top, as rows land faster than the glide back', () => {
    // Three frames between two rows: the glide makes up half a row's height.
    const burst = (list: ReturnType<typeof mountList>, rows = 20) => {
      native.glide = 10
      for (let row = 0; row < rows; row += 1) {
        list.arrive()
        settle(50)
      }
    }

    it('follows all of them', () => {
      const list = mountList(80)
      burst(list)
      expect(native.offset).toBeGreaterThan(300)
      settle(2000)
      expect(rowAtTop()).toEqual({ row: 'row 100', y: 0 })
    })

    it('lets the reader go at a drag, past the rows that still follow near the top', () => {
      const list = mountList(80)
      burst(list, 3)
      act(() => native.drag())
      scrollTo(600)
      const before = rowAtTop()
      burst(list)
      settle(2000)
      expect(rowAtTop()).toEqual(before)
    })

    it('leaves a drag alone from its start, near the top as it is there', () => {
      const list = mountList(80)
      burst(list, 3)
      expect(native.offset).toBeGreaterThan(0)
      act(() => native.drag())
      scrollTo(60)
      burst(list, 1)
      // Row 83 stood just above the view, and the finger goes on from where it was.
      expect(rowAtTop()).toEqual({ row: 'row 82', y: 0 })
      scrollTo(native.offset + 400)
      act(() => native.release())
      const before = rowAtTop()
      burst(list)
      settle(2000)
      expect(rowAtTop()).toEqual(before)
    })

    it('holds the reader who has left the top once the last row is half a second old', () => {
      const list = mountList(80)
      burst(list, 3)
      settle(500)
      scrollTo(600)
      const before = rowAtTop()
      burst(list)
      settle(2000)
      expect(rowAtTop()).toEqual(before)
    })
  })

  // A misjudged gap above can send a row out of the window and back for ever, at some offsets only.
  it('comes to rest wherever it is scrolled to, below rows shorter than the ones it has measured', () => {
    const SHORT = 50
    const list = mountList(50, null, (row) => (Number(row.slice(4)) > 50 ? SHORT : ROW_HEIGHT))
    for (let y = 0; y <= 50 * ROW_HEIGHT; y += 600) scrollTo(y)
    for (let burst = 0; burst < 3; burst += 1) {
      list.arrive(10)
      settle()
    }
    const end = native.offset
    scrollTo(end - 300)

    const restless = Array.from({ length: 2 * ROW_HEIGHT }, (_, up) => up).filter((up) => {
      scrollTo(end - 2 * ROW_HEIGHT + up)
      const { commits } = native
      settle()
      return native.commits > commits
    })

    expect(restless).toEqual([])
  })

  // Android sends one scroll event for all the scrolls in a frame.
  it('follows a scroll made after several rows land in one frame', () => {
    const list = mountList(200)
    for (const y of [900, 1800, 2700]) scrollTo(y)
    for (let index = 0; index < 5; index += 1) list.arrive()
    settle()
    expect(native.offset).toBe(2700 + 5 * ROW_HEIGHT)

    scrollTo(600)

    expect(blankHeight()).toBe(0)
  })

  it('mounts no more than its window when the window ends between two rows', () => {
    // Pixels at a density of 2.625. The window ends 6060 px down, where row 171 ends and 170 starts.
    const DENSITY = 2.625
    native.viewHeight = Math.fround(2020 / DENSITY)
    mountList(200, null, (row) => (row === 'row 171' ? 289 : 199) / DENSITY)

    // Each settle commits one batch of ten rows.
    for (let batch = 0; batch < 30; batch += 1) settle()

    expect(document.querySelectorAll('[data-row]')).toHaveLength(31)
  })

  it.each([
    ['a filling', 200, 0],
    ['a filling', 200, 600],
    ['a full', CAP, 0],
    ['a full', CAP, 600],
  ])(
    'stays on the rows in view while another screen covers %s buffer (%i), %i down',
    (_, count, y) => {
      const list = mountList(count)
      scrollTo(y)

      list.cover(true)
      arriveOneByOne(list)
      list.cover(false)
      settle()

      expect(blankHeight()).toBe(0)
    },
  )

  // Nothing scrolls the list then, so a window that shifted would wait for an event that never comes.
  it.each([
    ['a filling', 200, 0],
    ['a filling', 200, 1500],
    ['a full', CAP, 0],
    ['a full', CAP, 1500],
  ])(
    'stays on the rows in view as %s buffer (%i), %i down, catches up on being shown',
    (_, count, y) => {
      const list = mountList(count)
      for (let to = 0; to < y; to += 600) scrollTo(to)
      scrollTo(y)
      const before = rowAtTop()

      list.cover(true)
      settle()
      list.uncoverWith(200)
      settle()
      if (y > 0) expect(rowAtTop()).toEqual(before)
      expect(blankHeight()).toBe(0)

      list.arrive(40)
      settle()
      if (y > 0) expect(rowAtTop()).toEqual(before)
      expect(blankHeight()).toBe(0)
    },
  )

  it('keeps the rows in view through what lands under another screen, one cover after another', () => {
    const list = mountList(200)
    for (const y of [600, 1200, 1500]) scrollTo(y)
    const before = rowAtTop()

    for (let cover = 0; cover < 2; cover += 1) {
      list.cover(true)
      for (let row = 0; row < 40; row += 1) {
        list.arrive()
        settle(50)
      }
      list.cover(false)
      settleByFrame()
      expect(rowAtTop()).toEqual(before)
      // Under all that landed, or the rows never came in.
      expect(native.offset).toBe(1500 + 40 * (cover + 1) * ROW_HEIGHT)
      expect(blankHeight()).toBe(0)
    }
    list.arrive()
    settle()
    expect(rowAtTop()).toEqual(before)
  })

  it('shows what landed under another screen at once in a list left at its top', () => {
    const list = mountList(200)
    list.cover(true)
    list.arrive(40)
    settle()
    list.cover(false)
    expect(rowAtTop()).toEqual({ row: 'row 240', y: 0 })
    settleByFrame()
    expect(rowAtTop()).toEqual({ row: 'row 240', y: 0 })
  })

  it('keeps a row open at the top mounted through what lands under another screen', () => {
    const list = mountList(200, 'row 200')
    const mounted = rowElement('row 200')
    list.cover(true)
    list.arrive(200)
    settle()
    list.cover(false)
    settleByFrame()
    expect(rowElement('row 200')).toBe(mounted)
  })

  it('lands on a row that came in under another screen with its focus', () => {
    const list = mountList(200)
    scrollTo(600)
    list.cover(true)
    const row = list.widenWithFocus(1, 1)
    settle()
    expect(list.onFocusDone).not.toHaveBeenCalled()
    list.cover(false)
    settleByFrame(1000)
    expect(list.onFocusDone).toHaveBeenCalledTimes(1)
    expect(rowAtTop()).toEqual({ row, y: 0 })
  })
})

type Range = { first: number; last: number }
type RowLayouts = { getCellMetricsApprox: (index: number) => { offset: number; length: number } }
type VirtualizeUtils = {
  elementsThatOverlapOffsets: (
    offsets: number[],
    props: object,
    layouts: RowLayouts,
  ) => (number | undefined)[]
  computeWindowedRenderLimits: (
    props: object,
    maxToRenderPerBatch: number,
    windowSize: number,
    prev: Range,
    layouts: RowLayouts,
    scroll: { dt: number; offset: number; velocity: number; visibleLength: number },
  ) => Range
}

describe("the installed VirtualizedList's search for the row at a window edge", () => {
  // Row 29 ends at 2308.571289 and row 30 starts at 2308.571533, one float32 step on.
  const BETWEEN_ROWS = 2308.571411
  const rows = [
    { offset: 20, length: 56 },
    ...Array.from({ length: 28 }, (_, index) => ({ offset: 76 * (index + 1), length: 76 })),
    { offset: 2204, length: 104.571289 },
    ...Array.from({ length: 30 }, (_, index) => ({ offset: 2308.571533 + 76 * index, length: 76 })),
  ]
  const props = { data: rows, getItemCount: () => rows.length }
  const layouts = { getCellMetricsApprox: (index: number) => rows[index]! }
  let utils: VirtualizeUtils

  beforeAll(async () => {
    utils = (await loadListModule('VirtualizeUtils.js', {})) as VirtualizeUtils
  })

  const rowsAt = (...edges: number[]) => utils.elementsThatOverlapOffsets(edges, props, layouts)
  /** Two views of 100 are kept rendered either side of the one at `offset`. */
  const windowAt = (offset: number) =>
    utils.computeWindowedRenderLimits(props, 100, 5, { first: 0, last: 0 }, layouts, {
      dt: 0,
      offset,
      velocity: 0,
      visibleLength: 100,
    })

  it('finds the row below an edge between two rows', () => {
    expect(rowsAt(2250, BETWEEN_ROWS, 2400)).toEqual([29, 30, 31])
  })

  it('starts the window at the row below, when its start edge falls between two', () => {
    expect(windowAt(BETWEEN_ROWS + 200)).toEqual({ first: 30, last: 36 })
  })

  it('ends the window at the row below, when its end edge falls between two', () => {
    expect(windowAt(BETWEEN_ROWS - 300)).toEqual({ first: 23, last: 30 })
  })

  it('finds no row before the first or past the last', () => {
    expect(rowsAt(10)[0]).toBeUndefined()
    expect(rowsAt(5000)[0]).toBeUndefined()
  })

  it.each([
    ['inside a row', 100, 1],
    ["on two rows' shared boundary, the one above", 152, 1],
    ["on the first row's start", 20, 0],
  ])('finds the row of an edge %s', (_, edge, row) => {
    expect(rowsAt(edge)).toEqual([row])
  })
})
