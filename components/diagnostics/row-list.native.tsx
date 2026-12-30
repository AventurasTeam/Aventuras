import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react'
import {
  AppState,
  FlatList,
  PixelRatio,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type CellRendererProps,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { FOLLOW_TOP_DP, followTopThreshold } from './follow-top'
import { ListRow, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// Rows vary in height, so FlatList can't scroll past the cells it has measured. Each try takes it
// to the end of those. VirtualizedList measures its next batch on the same 50 ms default.
const FOCUS_RETRY_MS = 50
// A focus that can't be reached still ends: 15 s of tries since more rows measured, where 250 rows
// take a slow device about 6 s. Not by the clock, which goes on while a background app's timers rest.
const FOCUS_GIVE_UP_TRIES = 300
// Android anchors a list again a frame or so after drawing it. Between VirtualizedList's own window
// updates, every 50 ms from there: rows that share a render with one don't shift the window.
const REATTACH_MS = 80
// Two viewports either side: the default 21 would mount well over a hundred rows.
const OVERSCAN_VIEWS = 2
const WINDOW_SIZE = 1 + 2 * OVERSCAN_VIEWS
// FlatList's own count, and one no view shows more collapsed rows than: a longer list can't fit.
const INITIAL_ROWS = 10
const INITIAL_ROWS_SHORT = 40

// Longer than the glide back to the top takes.
const FOLLOW_ON_MS = 500
// Past any offset, and within the 32-bit integer Android reads it as.
const FROM_ANYWHERE = 2 ** 30

const styles = StyleSheet.create({ list: { flex: 1 } })

/**
 * Keeps the rows in view through inserts above; near the top, unless held, the list follows. While
 * `following` it does so from anywhere: rows that land during the glide back push it out of reach.
 * `topIndex` is for the render window (`useDrawnRows`), and native never gets it (`renderScroll`).
 */
function scrollAnchor(topIndex: number, holding: boolean, following: boolean) {
  // The threshold's key is left out: Android reads one that is present, null included, as a number.
  if (holding) return { minIndexForVisible: topIndex }
  const autoscrollToTopThreshold = following ? FROM_ANYWHERE : followTopThreshold()
  return { minIndexForVisible: topIndex, autoscrollToTopThreshold }
}

/**
 * Native anchors to the first view on screen. A higher index would count the views mounted, and one
 * of 2 or more can crash as rows before the anchor go (react-native #61166, open on 2026-12-24).
 */
function renderScroll({
  maintainVisibleContentPosition: anchor,
  ...props
}: ScrollViewProps): ReactElement<ScrollViewProps> {
  return (
    <ScrollView
      {...props}
      maintainVisibleContentPosition={anchor ? { ...anchor, minIndexForVisible: 0 } : undefined}
    />
  )
}

type Place = { top: number; bottom: number }

type Cells = {
  top: (key: string) => number | undefined
  bottom: (key: string) => number | undefined
  set: (key: string, place: Place) => void
  drop: (key: string) => void
  /** Hears each mounted cell whose height changes, one listener at a time. */
  onResize: (listener: (was: Place, is: Place) => void) => void
}

/** Where each mounted cell sits. */
function createCells(): Cells {
  const cells = new Map<string, Place>()
  let resized: Parameters<Cells['onResize']>[0] = () => {}
  return {
    top: (key) => cells.get(key)?.top,
    bottom: (key) => cells.get(key)?.bottom,
    set: (key, place) => {
      const was = cells.get(key)
      cells.set(key, place)
      if (was && was.bottom - was.top !== place.bottom - place.top) resized(was, place)
    },
    drop: (key) => void cells.delete(key),
    onResize: (listener) => void (resized = listener),
  }
}

const CellsContext = createContext<Cells | null>(null)

type ScrollOffset = {
  get: () => number
  set: (offset: number) => void
  onDrag: (down: boolean) => void
  fingerDown: () => boolean
  /** Dragged since it was last at the top; reaching it under the finger doesn't count. */
  dragged: () => boolean
  /** Near enough to the top to follow, and not dragged since it was last there. */
  followsTop: () => boolean
}

// Behind a function, as the cells are: written straight into state, the compiler skips the list.
function createScrollOffset(): ScrollOffset {
  let offset = 0
  let fingerDown = false
  let dragged = false
  const settle = () => {
    dragged = fingerDown || (dragged && offset > 0)
  }
  return {
    get: () => offset,
    set: (next) => {
      offset = next
      settle()
    },
    onDrag: (down) => {
      fingerDown = down
      settle()
    },
    fingerDown: () => fingerDown,
    dragged: () => dragged,
    followsTop: () => !dragged && offset <= FOLLOW_TOP_DP,
  }
}

/** FlatList's own cell, which also says where it sits while it's mounted. */
function MeasuredCell<T>({
  cellKey,
  index: _index,
  item: _item,
  onLayout,
  ...cell
}: CellRendererProps<T>): ReactElement {
  const cells = useContext(CellsContext)
  useLayoutEffect(() => () => cells?.drop(cellKey), [cells, cellKey])
  const report = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout
    cells?.set(cellKey, { top: y, bottom: y + height })
    onLayout?.(event)
  }
  return <View {...cell} onLayout={report} />
}

/**
 * Keeps a held list just off its top, on Android alone. Exactly at the edge of its first row, its
 * rounding can anchor to the spacer a burst of inserts leaves above it, which never moves: the view
 * goes blank.
 */
function useStandOffTop<T>(
  listRef: RefObject<FlatList<T> | null>,
  held: boolean,
): {
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  onDrag: (dragging: boolean) => void
} {
  const offset = useRef(0)
  const dragging = useRef(false)
  const step = useCallback(() => {
    if (Platform.OS !== 'android' || !held || dragging.current || offset.current > 0) return
    listRef.current?.scrollToOffset({ offset: 1, animated: false })
  }, [held, listRef])
  useEffect(() => {
    // Android sends no end-drag for a drag it cancels, so one from before the hold doesn't count.
    dragging.current = false
    step()
  }, [step])
  return {
    onScroll: (event) => {
      offset.current = event.nativeEvent.contentOffset.y
      step()
    },
    onDrag: (next) => {
      dragging.current = next
      step()
    },
  }
}

const PAD = Symbol('pad')
const PAD_KEY = 'pad'

type DrawnRows<T> = {
  rows: readonly T[]
  /** The row at the view's top, by its index in the rows drawn before these. */
  topIndex: number
  /** `rows` are drawn again for their own `topIndex`; the newer ones come in the next commit. */
  aiming: boolean
  /** An empty row follows the last. */
  padded: boolean
  /** The newest row the list is still on its way up to; null once it has had the time. */
  followed: string | null
}

/**
 * The rows FlatList draws. Its mounted window goes by index and shifts only when a commit changes
 * the count and moves the row at `minIndexForVisible`; else rows landing above unmount those in view.
 * So that index is aimed at the view's top row one commit ahead, and a full buffer's count padded.
 */
function useDrawnRows<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  topIndexOf: (rows: readonly T[]) => number,
  /** False while nothing shifts the window: the new rows then go in at once. */
  anchored: boolean,
  /** Whether a row that lands now is followed to the top, `following` one already or not. */
  followsTop: (following: boolean) => boolean,
): DrawnRows<T> & { stopFollowing: () => void } {
  // Compiled, `topIndexOf` would keep its first answer: what it reads changes with no render.
  'use no memo'
  const [drawn, setDrawn] = useState<DrawnRows<T>>({
    rows: items,
    topIndex: 0,
    aiming: false,
    padded: false,
    followed: null,
  })
  const { rows, topIndex: aimed, aiming, padded, followed } = drawn
  if (rows !== items && !aiming) {
    const moved = (index: number) => {
      const [was, is] = [rows[index], items[index]]
      return was === undefined || is === undefined ? was !== is : keyOf(was) !== keyOf(is)
    }
    const topIndex = topIndexOf(rows)
    if (anchored && topIndex !== aimed && (moved(topIndex) || moved(aimed))) {
      setDrawn({ rows, topIndex, aiming: true, padded, followed })
    } else {
      const count = rows.length + (padded ? 1 : 0)
      const newest = items[0]
      const landed = newest !== undefined && moved(0)
      setDrawn({
        rows: items,
        topIndex: aimed,
        aiming: false,
        padded: items.length === count,
        followed: !landed ? followed : followsTop(followed !== null) ? keyOf(newest) : null,
      })
    }
  }
  useLayoutEffect(() => {
    if (aiming) setDrawn((current) => ({ ...current, aiming: false }))
  }, [aiming])
  const stopFollowing = useCallback(
    () =>
      setDrawn((current) => (current.followed === null ? current : { ...current, followed: null })),
    [],
  )
  useEffect(() => {
    if (followed === null) return
    const timer = setTimeout(stopFollowing, FOLLOW_ON_MS)
    return () => clearTimeout(timer)
  }, [followed, stopFollowing])
  return { ...drawn, stopFollowing }
}

/**
 * `items` as they last were while the list was attached. Detached, Android anchors nothing, so what
 * lands under another screen waits until it does again, and the rows in view keep their place. With
 * no place to keep, `atTop`, it comes in as the list shows.
 */
function useAttachedItems<T>(
  items: readonly T[],
  routeFocused: boolean,
  atTop: () => boolean,
): readonly T[] {
  // Compiled, `atTop` would keep its first answer: what it reads changes with no render.
  'use no memo'
  const [attached, setAttached] = useState(routeFocused)
  if (attached !== routeFocused && (!routeFocused || atTop())) setAttached(routeFocused)
  useEffect(() => {
    if (!routeFocused) return
    const timer = setTimeout(() => setAttached(true), REATTACH_MS)
    return () => clearTimeout(timer)
  }, [routeFocused])
  const [held, setHeld] = useState(items)
  if (attached && held !== items) setHeld(items)
  return attached ? items : held
}

/** Fills its parent, which gives it a bounded height. Rows keep their place for inserts above. */
export function HubRowList<T>({
  items,
  keyOf,
  renderRow,
  expandedId,
  onExpandedChange,
  focusId,
  onFocusDone,
  footer,
}: HubRowListProps<T>): ReactElement {
  const listRef = useRef<FlatList<T | typeof PAD>>(null)
  const routeFocused = useIsRouteFocused()
  const [scrollOffset] = useState(createScrollOffset)
  // FlatList unmounts a row that newer ones push out of its window, taking a phone's Sheet with it,
  // so the list stays by the open row, and by the one an arrival is about to open.
  const holding = items.some((item) => {
    const key = keyOf(item)
    return key === expandedId || key === focusId
  })
  const atTop = () => !holding && scrollOffset.get() <= FOLLOW_TOP_DP
  const attachedItems = useAttachedItems(items, routeFocused, atTop)
  const [viewHeight, setViewHeight] = useState<number | null>(null)
  const [contentHeight, setContentHeight] = useState(0)
  const laidOut = viewHeight !== null
  const scrolls = laidOut && contentHeight > viewHeight
  // Once it fits, its first rows stay rendered: unanchored, an insert pushes the last row past the
  // render window until its next update, so an open row's Sheet would go and come back.
  const [hasFit, setHasFit] = useState(false)
  const fits =
    laidOut && contentHeight > 0 && !scrolls && attachedItems.length <= INITIAL_ROWS_SHORT
  if (!hasFit && fits) setHasFit(true)
  // FlatList keeps its first rows mounted however far down it is, and sizes the gap below them from
  // an average height. A row leaving the window can then move the content, the anchoring moves it
  // back, and the row returns, for ever. Until the window leaves the top there is no gap.
  const [leftTop, setLeftTop] = useState(false)
  const firstRows = hasFit ? INITIAL_ROWS_SHORT : INITIAL_ROWS
  const scrollEnd = laidOut ? Math.max(0, contentHeight - viewHeight) : 0
  const [cells] = useState(createCells)
  // Each insert it anchors freezes VirtualizedList's window until a scroll event. A list that can't
  // scroll sends none, nor does one detached under another screen, nor one told to anchor by the very
  // commit that brings the rows: so it anchors from the commit after.
  const anchors = scrolls && routeFocused
  const [anchorsSince, setAnchorsSince] = useState(anchors)
  useLayoutEffect(() => setAnchorsSince(anchors), [anchors])
  const anchored = anchors && anchorsSince

  const topIndexOf = (shown: readonly T[]) => {
    // In whole pixels, as Android picks its own anchor.
    const offset = PixelRatio.getPixelSizeForLayoutSize(scrollOffset.get())
    const index = shown.findIndex(
      (row) => PixelRatio.getPixelSizeForLayoutSize(cells.bottom(keyOf(row)) ?? 0) > offset,
    )
    return Math.max(0, index)
  }
  // Android holds the first view on screen by its own top: a tall row that closes to end above the
  // view would take the rows being read up with it. The row after it is held instead, or, if that
  // wasn't in view, its own header brought there, as `row-list-anchor.ts` does on web.
  useLayoutEffect(() => {
    cells.onResize((was, is) => {
      const offset = scrollOffset.get()
      const endsAbove = was.bottom > offset && is.bottom - is.top <= offset - was.top
      if (!endsAbove || viewHeight === null) return
      const nextInView = was.bottom < offset + viewHeight
      const to = nextInView ? offset + is.bottom - was.bottom : is.top
      listRef.current?.scrollToOffset({ offset: to, animated: false })
    })
  }, [cells, scrollOffset, viewHeight])
  // From a drag's start until the list rests, a fling included: a row landing near the top then
  // would pull the list back under the finger.
  const [dragging, setDragging] = useState(false)
  const followsTop = (following: boolean) => !holding && (following || scrollOffset.followsTop())
  const { rows, topIndex, padded, followed, stopFollowing } = useDrawnRows(
    attachedItems,
    keyOf,
    topIndexOf,
    anchored,
    followsTop,
  )
  const drawn = rows === items
  const live = {
    items,
    drawn,
    keyOf,
    expandedId,
    focusId,
    onExpandedChange,
    onFocusDone,
    scrollEnd,
  }
  const latest = useRef(live)
  useLayoutEffect(() => {
    latest.current = live
  })
  // Every other aim stops 1 px short. VirtualizedList freezes its window from an insert until a
  // scroll event, and an aim that moves nothing sends none, so the row would never measure.
  const aimShort = useRef(0)
  /** Set while the list looks for the focus row: ends that, reporting it done. */
  const endFocus = useRef<(() => void) | null>(null)
  // On phone `onFocusDone` opens the row, and one never reached would show its Sheet when it next
  // mounts. A row already open from the arrival, as on tablet, stays so.
  const giveUpFocus = useCallback(() => {
    const { expandedId: open, focusId: sought, onExpandedChange: change } = latest.current
    endFocus.current?.()
    if (open !== sought) change?.(null)
  }, [])

  const data: readonly (T | typeof PAD)[] = padded ? [...rows, PAD] : rows

  // Ahead of the focus effect, whose first aim has to win.
  const standOffTop = useStandOffTop(listRef, holding && scrolls)

  useEffect(() => {
    if (focusId == null || !routeFocused) return
    const indexOfFocus = () =>
      latest.current.items.findIndex((item) => latest.current.keyOf(item) === focusId)
    if (indexOfFocus() < 0) {
      latest.current.onFocusDone?.()
      return
    }
    if (!laidOut) return
    let first = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      clearTimeout(timer)
      endFocus.current = null
    }
    const end = () => {
      stop()
      latest.current.onFocusDone?.()
    }
    endFocus.current = end
    let furthest = -1
    let triesSince = 0
    const isStuck = () => {
      const { scrollEnd: lowest } = latest.current
      triesSince = lowest > furthest ? 0 : triesSince + 1
      furthest = Math.max(furthest, lowest)
      return triesSince >= FOCUS_GIVE_UP_TRIES
    }
    const attempt = () => {
      const index = indexOfFocus()
      if (index < 0) {
        end()
        return
      }
      // FlatList throws for an index past the rows it has, and gets the newest a commit late.
      if (!latest.current.drawn) {
        timer = setTimeout(attempt, FOCUS_RETRY_MS)
        return
      }
      const stuck = isStuck()
      const { items: rows, keyOf: keyOfRow, scrollEnd: lowest } = latest.current
      const top = cells.top(focusId)
      // Content ends with the rows measured so far. An aim past that is final only once the last
      // row has measured.
      const placed =
        top !== undefined &&
        (top <= lowest || cells.top(keyOfRow(rows[rows.length - 1]!)) !== undefined)
      if (placed) {
        listRef.current?.scrollToOffset({ offset: top, animated: false })
        // The rows above may still be settling after the first aim.
        if (!first) {
          end()
          return
        }
      } else if (stuck) {
        giveUpFocus()
        return
      } else {
        if (top === undefined) {
          listRef.current?.scrollToIndex({
            index,
            viewPosition: 0,
            viewOffset: aimShort.current,
            animated: false,
          })
        } else {
          listRef.current?.scrollToOffset({ offset: lowest - aimShort.current, animated: false })
        }
        aimShort.current = 1 - aimShort.current
      }
      first = false
      timer = setTimeout(attempt, FOCUS_RETRY_MS)
    }
    attempt()
    return stop
  }, [focusId, routeFocused, laidOut, cells, giveUpFocus])

  // Stable, so a row re-renders for its own changes alone.
  const changeExpanded = useCallback((id: string | null) => {
    // Opening a row while the list looks for another is the user's choice: the arrival gives way.
    if (id !== null) endFocus.current?.()
    latest.current.onExpandedChange?.(id)
  }, [])
  const singleOpen = expandedId !== undefined && onExpandedChange !== undefined
  const onScrollBeginDrag = () => {
    scrollOffset.onDrag(true)
    setDragging(true)
    stopFollowing()
    standOffTop.onDrag(true)
    if (endFocus.current !== null) giveUpFocus()
  }
  // Android reports no end for a drag it takes away, a swipe up for Home among them. So whatever
  // shows that the finger has gone ends the hold: a new touch, a cover, the app left.
  const endLostDrag = useCallback(() => {
    scrollOffset.onDrag(false)
    setDragging(false)
  }, [scrollOffset])
  useEffect(() => {
    if (!routeFocused) endLostDrag()
  }, [routeFocused, endLostDrag])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') endLostDrag()
    })
    return () => subscription.remove()
  }, [endLostDrag])
  // A tap that stops a fling drops its `onMomentumScrollEnd`: back at the top, a drag is over too.
  const endDragAtTop = () => {
    if (!scrollOffset.dragged()) setDragging(false)
  }

  return (
    <CellsContext.Provider value={cells}>
      <FlatList
        ref={listRef}
        style={styles.list}
        data={data}
        keyExtractor={(row) => (row === PAD ? PAD_KEY : keyOf(row))}
        extraData={expandedId}
        CellRendererComponent={MeasuredCell}
        renderItem={({ item }) => {
          if (item === PAD) return null
          const key = keyOf(item)
          return (
            <ListRow
              rowKey={key}
              item={item}
              expanded={singleOpen ? key === expandedId : undefined}
              onExpandedChange={changeExpanded}
              renderRow={renderRow}
            />
          )
        }}
        ListFooterComponent={footer === undefined ? null : <>{footer}</>}
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={
          anchored ? scrollAnchor(topIndex, holding || dragging, followed !== null) : undefined
        }
        renderScrollComponent={renderScroll}
        windowSize={WINDOW_SIZE}
        initialNumToRender={leftTop ? 0 : firstRows}
        onLayout={(event) => setViewHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setContentHeight(height)}
        onScroll={(event) => {
          scrollOffset.set(event.nativeEvent.contentOffset.y)
          endDragAtTop()
          standOffTop.onScroll(event)
          setLeftTop(laidOut && event.nativeEvent.contentOffset.y > OVERSCAN_VIEWS * viewHeight)
        }}
        // iOS ends each drag, and tells of a second finger here too.
        onTouchStart={Platform.OS === 'android' ? endLostDrag : undefined}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={() => {
          scrollOffset.onDrag(false)
          endDragAtTop()
          standOffTop.onDrag(false)
        }}
        // Sent as any glide ends, the one that a drag breaks off too.
        onMomentumScrollEnd={() => {
          if (!scrollOffset.fingerDown()) setDragging(false)
        }}
        // The row is below the last measured one, where the content ends. An estimate from the
        // average height can stop so far above it that no more rows render.
        onScrollToIndexFailed={() => {
          listRef.current?.scrollToOffset({
            offset: latest.current.scrollEnd - aimShort.current,
            animated: false,
          })
        }}
      />
    </CellsContext.Provider>
  )
}
