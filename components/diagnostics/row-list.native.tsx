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
  FlatList,
  PixelRatio,
  Platform,
  StyleSheet,
  View,
  type CellRendererProps,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { ListRow, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// Within about a row and a half of the top, the list follows the newest rows as they arrive.
const FOLLOW_TOP_DP = 96
// The threshold's key is left out: Android reads one that is present, null included, as a number.
const HOLD = { minIndexForVisible: 0 }
// Rows vary in height, so FlatList can't scroll past the cells it has measured. Each try takes it
// to the end of those. VirtualizedList measures its next batch on the same 50 ms default.
const FOCUS_RETRY_MS = 50
// Two viewports either side: the default 21 would mount well over a hundred rows.
const OVERSCAN_VIEWS = 2
const WINDOW_SIZE = 1 + 2 * OVERSCAN_VIEWS
// FlatList's own count, and one no view shows more collapsed rows than: a longer list can't fit.
const INITIAL_ROWS = 10
const INITIAL_ROWS_SHORT = 40

const styles = StyleSheet.create({ list: { flex: 1 } })

/** Keeps the rows in view through inserts above; near the top, unless held, the list follows. */
function scrollAnchor(holding: boolean) {
  if (holding) return HOLD
  // Android compares it with physical pixels, iOS with points.
  const autoscrollToTopThreshold =
    Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(FOLLOW_TOP_DP) : FOLLOW_TOP_DP
  return { minIndexForVisible: 0, autoscrollToTopThreshold }
}

type CellTops = {
  get: (key: string) => number | undefined
  set: (key: string, top: number) => void
  drop: (key: string) => void
}

function createCellTops(): CellTops {
  const tops = new Map<string, number>()
  return {
    get: (key) => tops.get(key),
    set: (key, top) => void tops.set(key, top),
    drop: (key) => void tops.delete(key),
  }
}

const CellTopsContext = createContext<CellTops | null>(null)

/** FlatList's own cell, which also says where it sits while it's mounted. */
function MeasuredCell<T>({
  cellKey,
  index: _index,
  item: _item,
  onLayout,
  ...cell
}: CellRendererProps<T>): ReactElement {
  const cellTops = useContext(CellTopsContext)
  useLayoutEffect(() => () => cellTops?.drop(cellKey), [cellTops, cellKey])
  const report = (event: LayoutChangeEvent) => {
    cellTops?.set(cellKey, event.nativeEvent.layout.y)
    onLayout?.(event)
  }
  return <View {...cell} onLayout={report} />
}

/**
 * Keeps a held list just off its top. Exactly at the edge of its first row, Android's rounding can
 * anchor to the spacer a burst of inserts leaves above it, which never moves: the view goes blank.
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
    if (!held || dragging.current || offset.current > 0) return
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
  const listRef = useRef<FlatList<T>>(null)
  const routeFocused = useIsRouteFocused()
  const [viewHeight, setViewHeight] = useState<number | null>(null)
  const [contentHeight, setContentHeight] = useState(0)
  const laidOut = viewHeight !== null
  const scrolls = laidOut && contentHeight > viewHeight
  // Once it fits, its first rows stay rendered: unanchored, an insert pushes the last row past the
  // render window until its next update, so an open row's Sheet would go and come back.
  const [hasFit, setHasFit] = useState(false)
  const fits = laidOut && contentHeight > 0 && !scrolls && items.length <= INITIAL_ROWS_SHORT
  if (!hasFit && fits) setHasFit(true)
  // FlatList keeps its first rows mounted however far down it is, and sizes the gap below them from
  // an average height. A row leaving the window can then move the content, the anchoring moves it
  // back, and the row returns, for ever. Until the window leaves the top there is no gap.
  const [leftTop, setLeftTop] = useState(false)
  const firstRows = hasFit ? INITIAL_ROWS_SHORT : INITIAL_ROWS
  const scrollEnd = laidOut ? Math.max(0, contentHeight - viewHeight) : 0
  const latest = useRef({ items, keyOf, onExpandedChange, onFocusDone, scrollEnd })
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onExpandedChange, onFocusDone, scrollEnd }
  })
  const [cellTops] = useState(createCellTops)
  // Every other aim stops 1 px short. VirtualizedList freezes its window from an insert until a
  // scroll event, and an aim that moves nothing sends none, so the row would never measure.
  const aimShort = useRef(0)
  /** Set while the list looks for the focus row: ends that, reporting it done. */
  const endFocus = useRef<(() => void) | null>(null)

  // FlatList unmounts a row that newer ones push out of its window, taking a phone's Sheet with it,
  // so the list stays by the open row, and by the one an arrival is about to open.
  const holding = items.some((item) => {
    const key = keyOf(item)
    return key === expandedId || key === focusId
  })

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
    const attempt = () => {
      const index = indexOfFocus()
      if (index < 0) {
        end()
        return
      }
      const { items: rows, keyOf: keyOfRow, scrollEnd: lowest } = latest.current
      const top = cellTops.get(focusId)
      // Content ends with the rows measured so far. An aim past that is final only once the last
      // row has measured.
      const placed =
        top !== undefined &&
        (top <= lowest || cellTops.get(keyOfRow(rows[rows.length - 1]!)) !== undefined)
      if (placed) {
        listRef.current?.scrollToOffset({ offset: top, animated: false })
        // The rows above may still be settling after the first aim.
        if (!first) {
          end()
          return
        }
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
  }, [focusId, routeFocused, laidOut, cellTops])

  // Stable, so a row re-renders for its own changes alone.
  const changeExpanded = useCallback((id: string | null) => {
    // Opening a row while the list looks for another is the user's choice: the arrival gives way.
    if (id !== null) endFocus.current?.()
    latest.current.onExpandedChange?.(id)
  }, [])
  const singleOpen = expandedId !== undefined && onExpandedChange !== undefined
  const onScrollBeginDrag = () => {
    standOffTop.onDrag(true)
    if (endFocus.current === null) return
    endFocus.current()
    // On phone `onFocusDone` opens the row, and one never reached would show its Sheet when it next
    // mounts. A row already open from the arrival, as on tablet, stays so.
    if (expandedId !== focusId) onExpandedChange?.(null)
  }

  return (
    <CellTopsContext.Provider value={cellTops}>
      <FlatList
        ref={listRef}
        style={styles.list}
        data={items}
        keyExtractor={keyOf}
        extraData={expandedId}
        CellRendererComponent={MeasuredCell}
        renderItem={({ item }) => {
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
        // Each insert it anchors freezes VirtualizedList's window until a scroll event. A list that
        // can't scroll sends none, nor does one detached under another screen.
        maintainVisibleContentPosition={scrolls && routeFocused ? scrollAnchor(holding) : undefined}
        windowSize={WINDOW_SIZE}
        initialNumToRender={leftTop ? 0 : firstRows}
        onLayout={(event) => setViewHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setContentHeight(height)}
        onScroll={(event) => {
          standOffTop.onScroll(event)
          setLeftTop(laidOut && event.nativeEvent.contentOffset.y > OVERSCAN_VIEWS * viewHeight)
        }}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={() => standOffTop.onDrag(false)}
        // The row is below the last measured one, where the content ends. An estimate from the
        // average height can stop so far above it that no more rows render.
        onScrollToIndexFailed={() => {
          listRef.current?.scrollToOffset({
            offset: latest.current.scrollEnd - aimShort.current,
            animated: false,
          })
        }}
      />
    </CellTopsContext.Provider>
  )
}
