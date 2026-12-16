import type { ReactElement, Ref } from 'react'

export type ModelVirtualListHandle = {
  /**
   * Centers the row whose `keyOf` is `key`, found in the list's own items when called, without
   * animation; a no-op for a key it doesn't hold.
   */
  scrollToKey: (key: string) => void
}

export type ModelVirtualListProps<T> = {
  items: readonly T[]
  keyOf: (item: T) => string
  renderItem: (item: T, index: number) => ReactElement
  /** Max scroll-area height in px. Web fits the measured rows; native FlatList needs a fixed height,
   * so it takes `estimatedRowHeight` rows, up to this. */
  maxHeight: number
  estimatedRowHeight: number
  /** A user-initiated scroll of the list; never fired by `scrollToKey`. */
  onUserScroll?: () => void
  testID?: string
  ref?: Ref<ModelVirtualListHandle>
}

/** The bounded height a `View all` list takes. */
export const MODEL_LIST_HEIGHT = 420
/** A model row's height before it is measured: the phone touch floor. */
export const MODEL_ROW_ESTIMATE = 44
