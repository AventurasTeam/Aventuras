import {
  createContext,
  memo,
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

import { rowExpansion, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// Within two collapsed rows of the top, the list follows the newest rows as they arrive.
const FOLLOW_TOP_DP = 96
// The threshold's key is left out: Android reads one that is present, null included, as a number.
const HOLD = { minIndexForVisible: 0 }
// Rows vary in height, so FlatList can't scroll past the cells it has measured. Each try takes it to
// the end of those, where it measures the next batch, on this same period.
const FOCUS_RETRY_MS = 50
// Two viewports either side: the default 21 would mount most of a 500-row buffer.
const WINDOW_SIZE = 5
// FlatList's own count, and one no view shows more collapsed rows than: a longer list can't fit.
const INITIAL_ROWS = 10
const INITIAL_ROWS_SHORT = 40

const styles = StyleSheet.create({ list: { flex: 1 } })

/** The option that keeps the rows in view through inserts above; near the top, unless held, it follows. */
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

type ListRowProps<T> = {
  rowKey: string
  item: T
  /** Undefined unless the list holds single-open. */
  expanded: boolean | undefined
  onExpandedChange: (id: string | null) => void
  renderRow: HubRowListProps<T>['renderRow']
}

/** Memoized: FlatList renders every mounted cell on each insert, and an open row's Sheet is costly. */
const ListRow = memo(function ListRow<T>({
  rowKey,
  item,
  expanded,
  onExpandedChange,
  renderRow,
}: ListRowProps<T>) {
  const expandedId = expanded === undefined ? undefined : expanded ? rowKey : null
  return <>{renderRow(item, rowExpansion(rowKey, expandedId, onExpandedChange))}</>
}) as <T>(props: ListRowProps<T>) => ReactElement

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
  useEffect(step, [step])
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
  // Once it has, its first rows are always rendered: with nothing anchored, an insert pushes the last
  // row past the render window until its next update, and an open row's Sheet would go and come back.
  const [hasFit, setHasFit] = useState(false)
  const fits = laidOut && contentHeight > 0 && !scrolls && items.length <= INITIAL_ROWS_SHORT
  if (!hasFit && fits) setHasFit(true)
  const scrollEnd = laidOut ? Math.max(0, contentHeight - viewHeight) : 0
  const latest = useRef({ items, keyOf, onExpandedChange, onFocusDone, scrollEnd })
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onExpandedChange, onFocusDone, scrollEnd }
  })
  const [cellTops] = useState(createCellTops)
  // Every other aim stops 1 px short. VirtualizedList freezes its window until each insert's scroll
  // event has come, and an aim that moves nothing sends none, so the row would never measure.
  const aimShort = useRef(0)
  /** Set while the list looks for the focus row: ends that, reporting it done. */
  const endFocus = useRef<(() => void) | null>(null)

  // FlatList unmounts a row that newer ones push out of its window, and a phone's Sheet goes with it,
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
    aimShort.current = 0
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
      // The content ends with the rows measured so far, so an aim past that stops short of the row's
      // place until more have, or until the last row has.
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
        // Absent while the rows fit: each insert it anchors freezes VirtualizedList's window until a
        // scroll event, and a list that can't scroll sends none.
        maintainVisibleContentPosition={scrolls ? scrollAnchor(holding) : undefined}
        windowSize={WINDOW_SIZE}
        initialNumToRender={hasFit ? INITIAL_ROWS_SHORT : INITIAL_ROWS}
        onLayout={(event) => setViewHeight(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, height) => setContentHeight(height)}
        onScroll={standOffTop.onScroll}
        onScrollBeginDrag={onScrollBeginDrag}
        onScrollEndDrag={() => standOffTop.onDrag(false)}
        // Jump towards the estimate so the list renders cells there; the focus effect retries.
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          const estimate = Math.min(index * averageItemLength, latest.current.scrollEnd)
          listRef.current?.scrollToOffset({
            offset: estimate - aimShort.current,
            animated: false,
          })
        }}
      />
    </CellTopsContext.Provider>
  )
}
