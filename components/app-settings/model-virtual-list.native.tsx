import { useEffect, useImperativeHandle, useRef, useState, type ReactElement } from 'react'
import { FlatList, StyleSheet, View, type LayoutChangeEvent } from 'react-native'

import type { ModelVirtualListProps } from './model-virtual-list-types'

export { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE } from './model-virtual-list-types'

// One viewport either side, plus the `initialNumToRender` rows FlatList never unmounts: ~40 rows
// in all here. Its default of 21 viewports would mount most catalogs whole.
const WINDOW_SIZE = 3

const styles = StyleSheet.create({ list: { flexGrow: 0, flexShrink: 0 } })

/**
 * A bounded-height list that mounts only the rows around the view. Rows share the first row's
 * measured height: without `getItemLayout`, FlatList can't scroll past measured rows.
 */
export function ModelVirtualList<T>({
  items,
  keyOf,
  renderItem,
  maxHeight,
  estimatedRowHeight,
  onUserScroll,
  testID,
  ref,
}: ModelVirtualListProps<T>): ReactElement {
  const height = Math.min(maxHeight, items.length * estimatedRowHeight)
  const listRef = useRef<FlatList<T>>(null)
  const [measuredRowHeight, setMeasuredRowHeight] = useState<number | null>(null)
  const rowHeight = measuredRowHeight ?? estimatedRowHeight
  // A scroll asked for before the first row measured lands at the estimate's offset. Held by key:
  // new items before the measure can move the row.
  const pendingKey = useRef<string | null>(null)
  const measured = measuredRowHeight !== null

  useImperativeHandle(
    ref,
    () => ({
      scrollToKey: (key) => {
        const index = items.findIndex((item) => keyOf(item) === key)
        if (index < 0) return
        if (!measured) pendingKey.current = key
        listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
      },
    }),
    [items, keyOf, measured],
  )

  // After the render that hands FlatList the measured layout, so the offset reads it.
  useEffect(() => {
    const key = pendingKey.current
    if (!measured || key === null) return
    pendingKey.current = null
    const index = items.findIndex((item) => keyOf(item) === key)
    if (index >= 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
  }, [measured, items, keyOf])

  const getItemLayout = (_data: ArrayLike<T> | null | undefined, index: number) => ({
    length: rowHeight,
    offset: rowHeight * index,
    index,
  })

  const onFirstRowLayout = (event: LayoutChangeEvent) => {
    const layoutHeight = event.nativeEvent.layout.height
    if (layoutHeight > 0) setMeasuredRowHeight(layoutHeight)
  }

  return (
    <FlatList
      ref={listRef}
      testID={testID}
      data={items}
      keyExtractor={keyOf}
      // Every row gets the same wrapper, so a row moving into or out of index 0 keeps its state.
      renderItem={({ item, index }) => (
        <View onLayout={index === 0 ? onFirstRowLayout : undefined}>{renderItem(item, index)}</View>
      )}
      getItemLayout={getItemLayout}
      style={[styles.list, { height }]}
      nestedScrollEnabled
      // As the pane does: a row's first tap must not go to closing the keyboard.
      keyboardShouldPersistTaps="handled"
      initialNumToRender={Math.ceil(height / estimatedRowHeight)}
      windowSize={WINDOW_SIZE}
      onScrollBeginDrag={onUserScroll}
    />
  )
}
