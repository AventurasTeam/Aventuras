import { useEffect, useImperativeHandle, useRef, useState, type ReactElement } from 'react'
import { FlatList, StyleSheet, View, type LayoutChangeEvent } from 'react-native'

import type { ModelVirtualListProps } from './model-virtual-list-types'

export { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE } from './model-virtual-list-types'

// One viewport either side of the visible one. FlatList also keeps its first screenful mounted for
// good, so a 420 px list of 44 px rows stays near 40 rows; its default of 21 viewports would mount
// most catalogs whole.
const WINDOW_SIZE = 3

const styles = StyleSheet.create({ list: { flexGrow: 0, flexShrink: 0 } })

/**
 * A list of bounded height with its own scroll that mounts only the rows around the view. Rows are
 * single-line, so every row takes the first row's measured height: without `getItemLayout`, FlatList
 * can't scroll past the rows it has measured.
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
  // A scroll asked for before the first row measured lands at the estimate's offset.
  const pendingIndex = useRef<number | null>(null)
  const measured = measuredRowHeight !== null

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index) => {
        if (!Number.isInteger(index) || index < 0 || index >= items.length) return
        if (!measured) pendingIndex.current = index
        listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
      },
    }),
    [items.length, measured],
  )

  // After the render that hands FlatList the measured layout, so the offset reads it.
  useEffect(() => {
    const index = pendingIndex.current
    if (!measured || index === null) return
    pendingIndex.current = null
    if (index < items.length) {
      listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
    }
  }, [measured, items.length])

  const getItemLayout = (_data: ArrayLike<T> | null | undefined, index: number) => ({
    length: rowHeight,
    offset: rowHeight * index,
    index,
  })

  const onFirstRowLayout = (event: LayoutChangeEvent) => {
    const measured = event.nativeEvent.layout.height
    if (measured > 0) setMeasuredRowHeight(measured)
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
