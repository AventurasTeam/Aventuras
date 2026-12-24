import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { FlatList, StyleSheet } from 'react-native'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { rowExpansion, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// Within two collapsed rows of the top, the list follows the newest rows as they arrive.
const FOLLOW_TOP_PX = 96
// Rows vary in height, so a target past the measured cells fails until they measure.
const FOCUS_RETRIES = 10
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

  useEffect(() => {
    if (focusId == null || !routeFocused) return
    const indexOfFocus = () =>
      latest.current.items.findIndex((item) => latest.current.keyOf(item) === focusId)
    const done = () => latest.current.onFocusDone?.()
    if (indexOfFocus() < 0) {
      done()
      return
    }
    if (!laidOut) return
    let attempts = 0
    let landed = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const attempt = () => {
      timer = null
      const index = indexOfFocus()
      if (index < 0) {
        done()
        return
      }
      scrollFailed.current = false
      listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: false })
      // Below the highest measured cell, a target not measured itself lands at an averaged offset
      // and doesn't fail: a second aim corrects it once the cells there have measured.
      const settled = landed && !scrollFailed.current
      if (settled || attempts >= FOCUS_RETRIES) {
        done()
        return
      }
      landed = !scrollFailed.current
      attempts += 1
      timer = setTimeout(attempt, FOCUS_RETRY_MS)
    }
    attempt()
    return () => {
      if (timer !== null) clearTimeout(timer)
    }
  }, [focusId, routeFocused, laidOut])

  return (
    <FlatList
      ref={listRef}
      style={styles.list}
      data={items}
      keyExtractor={keyOf}
      extraData={expandedId}
      renderItem={({ item }) => (
        <>{renderRow(item, rowExpansion(keyOf(item), expandedId, onExpandedChange))}</>
      )}
      ListFooterComponent={footer === undefined ? null : <>{footer}</>}
      keyboardShouldPersistTaps="handled"
      maintainVisibleContentPosition={{
        minIndexForVisible: 0,
        autoscrollToTopThreshold: FOLLOW_TOP_PX,
      }}
      windowSize={WINDOW_SIZE}
      onLayout={() => setLaidOut(true)}
      // Jump to the estimate so the list renders cells there; the focus effect retries.
      onScrollToIndexFailed={({ index, averageItemLength }) => {
        scrollFailed.current = true
        listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false })
      }}
    />
  )
}
