import {
  memo,
  useCallback,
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

const styles = StyleSheet.create({ list: { flex: 1 } })

/** The option that keeps the rows in view through inserts above; near the top, unless held, it follows. */
function scrollAnchor(holding: boolean) {
  if (holding) return HOLD
  // Android compares it with physical pixels, iOS with points.
  const autoscrollToTopThreshold =
    Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(FOLLOW_TOP_DP) : FOLLOW_TOP_DP
  return { minIndexForVisible: 0, autoscrollToTopThreshold }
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
  const [laidOut, setLaidOut] = useState(false)
  const latest = useRef({ items, keyOf, onExpandedChange, onFocusDone })
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onExpandedChange, onFocusDone }
  })
  // Set by onScrollToIndexFailed, which FlatList calls synchronously from inside scrollToIndex.
  const scrollFailed = useRef(false)
  const keysInView = useRef<ReadonlySet<string>>(new Set())
  /** Set while the list looks for the focus row: ends that, reporting it done. */
  const endFocus = useRef<(() => void) | null>(null)

  // FlatList unmounts a row that newer ones push out of its window, and a phone's Sheet goes with it,
  // so the list stays by the open row, and by the one an arrival is about to open.
  const holding = items.some((item) => {
    const key = keyOf(item)
    return key === expandedId || key === focusId
  })

  // Ahead of the focus effect, whose first aim has to win.
  const standOffTop = useStandOffTop(listRef, holding && laidOut)

  useEffect(() => {
    if (focusId == null || !routeFocused) return
    const indexOfFocus = () =>
      latest.current.items.findIndex((item) => latest.current.keyOf(item) === focusId)
    if (indexOfFocus() < 0) {
      latest.current.onFocusDone?.()
      return
    }
    if (!laidOut) return
    let aimedIndex: number | null = null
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
      scrollFailed.current = false
      listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: false })
      // An aim at a row not measured at its index lands at an average, unreported: only a second
      // one at that index, with the row in view, is exact.
      if (index === aimedIndex && !scrollFailed.current && keysInView.current.has(focusId)) {
        end()
        return
      }
      aimedIndex = scrollFailed.current ? null : index
      timer = setTimeout(attempt, FOCUS_RETRY_MS)
    }
    attempt()
    return stop
  }, [focusId, routeFocused, laidOut])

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
    <FlatList
      ref={listRef}
      style={styles.list}
      data={items}
      keyExtractor={keyOf}
      extraData={expandedId}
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
      maintainVisibleContentPosition={scrollAnchor(holding)}
      windowSize={WINDOW_SIZE}
      onLayout={() => setLaidOut(true)}
      onScroll={standOffTop.onScroll}
      onScrollBeginDrag={onScrollBeginDrag}
      onScrollEndDrag={() => standOffTop.onDrag(false)}
      onViewableItemsChanged={({ viewableItems }) => {
        keysInView.current = new Set(viewableItems.map((token) => token.key))
      }}
      // Jump to the estimate so the list renders cells there; the focus effect retries.
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        scrollFailed.current = true
        listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
      }}
    />
  )
}
