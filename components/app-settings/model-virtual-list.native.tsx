import { useImperativeHandle, useRef, type ReactElement } from 'react'
import { FlatList, StyleSheet } from 'react-native'

import type { ModelVirtualListProps } from './model-virtual-list-types'

export { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE } from './model-virtual-list-types'

// One viewport either side of the visible one. FlatList also keeps its first screenful mounted for
// good, so a 420 px list of 44 px rows stays near 40 rows; its default of 21 viewports would mount
// most catalogs whole.
const WINDOW_SIZE = 3
// A row past the rendered window has no frame to scroll to until the list renders around it.
const SCROLL_RETRY_LIMIT = 5
const SCROLL_RETRY_DELAY_MS = 50

const styles = StyleSheet.create({ list: { flexGrow: 0, flexShrink: 0 } })

type ScrollToIndexFailure = { index: number; averageItemLength: number }

/** A list of bounded height with its own scroll that mounts only the rows around the view. */
export function ModelVirtualList<T>({
  items,
  keyOf,
  renderItem,
  height,
  estimatedRowHeight,
  onUserScroll,
  testID,
  ref,
}: ModelVirtualListProps<T>): ReactElement {
  const listRef = useRef<FlatList<T>>(null)
  const retries = useRef(0)

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index) => {
        if (!Number.isInteger(index) || index < 0 || index >= items.length) return
        retries.current = 0
        listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
      },
    }),
    [items.length],
  )

  const onScrollToIndexFailed = ({ index, averageItemLength }: ScrollToIndexFailure) => {
    const rowHeight = averageItemLength > 0 ? averageItemLength : estimatedRowHeight
    listRef.current?.scrollToOffset({
      offset: Math.max(0, rowHeight * index - height / 2),
      animated: false,
    })
    if (retries.current >= SCROLL_RETRY_LIMIT) return
    retries.current += 1
    setTimeout(() => {
      listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
    }, SCROLL_RETRY_DELAY_MS)
  }

  return (
    <FlatList
      ref={listRef}
      testID={testID}
      data={items}
      keyExtractor={keyOf}
      renderItem={({ item, index }) => renderItem(item, index)}
      style={[styles.list, { height }]}
      nestedScrollEnabled
      // As the pane does: a row's first tap must not go to closing the keyboard.
      keyboardShouldPersistTaps="handled"
      initialNumToRender={Math.ceil(height / estimatedRowHeight)}
      windowSize={WINDOW_SIZE}
      onScrollBeginDrag={onUserScroll}
      onScrollToIndexFailed={onScrollToIndexFailed}
    />
  )
}
