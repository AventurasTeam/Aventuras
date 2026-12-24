import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { FlatList, StyleSheet } from 'react-native'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { rowExpansion, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// Within two collapsed rows of the top, the list follows the newest rows as they arrive.
const FOLLOW_TOP_PX = 96
// Rows vary in height, so FlatList can't scroll past the cells it has measured. Each try takes it to
// the end of those, where it measures the next batch, on this same period.
const FOCUS_RETRY_MS = 50
// Two viewports either side: the default 21 would mount most of a 500-row buffer.
const WINDOW_SIZE = 5

const styles = StyleSheet.create({ list: { flex: 1 } })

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
  const latest = useRef({ items, keyOf, onFocusDone })
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onFocusDone }
  })
  // Set by onScrollToIndexFailed, which FlatList calls synchronously from inside scrollToIndex.
  const scrollFailed = useRef(false)
  const keysInView = useRef<ReadonlySet<string>>(new Set())
  /** Set while the list looks for the focus row: ends that, reporting it done. */
  const endFocus = useRef<(() => void) | null>(null)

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

  // Opening a row while the list looks for another is the user's choice: the arrival gives way.
  const changeExpanded =
    onExpandedChange === undefined
      ? undefined
      : (id: string | null) => {
          if (id !== null) endFocus.current?.()
          onExpandedChange(id)
        }
  const onScrollBeginDrag = () => {
    if (endFocus.current === null) return
    endFocus.current()
    // `onFocusDone` opens the row, and one never reached would show its Sheet when it next mounts.
    onExpandedChange?.(null)
  }

  return (
    <FlatList
      ref={listRef}
      style={styles.list}
      data={items}
      keyExtractor={keyOf}
      extraData={expandedId}
      renderItem={({ item }) => (
        <>{renderRow(item, rowExpansion(keyOf(item), expandedId, changeExpanded))}</>
      )}
      ListFooterComponent={footer === undefined ? null : <>{footer}</>}
      keyboardShouldPersistTaps="handled"
      maintainVisibleContentPosition={{
        minIndexForVisible: 0,
        autoscrollToTopThreshold: FOLLOW_TOP_PX,
      }}
      windowSize={WINDOW_SIZE}
      onLayout={() => setLaidOut(true)}
      onScrollBeginDrag={onScrollBeginDrag}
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
