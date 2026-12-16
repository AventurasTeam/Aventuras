import type { ReactElement, Ref } from 'react'

export type ModelVirtualListHandle = {
  /** Scrolls the list so row `index` is centered, without animation; a no-op out of range. */
  scrollToIndex: (index: number) => void
}

export type ModelVirtualListProps<T> = {
  items: readonly T[]
  keyOf: (item: T) => string
  renderItem: (item: T, index: number) => ReactElement
  /**
   * The most height the list's own scroll area takes, in px. Web sizes to the measured rows; native
   * FlatList needs a fixed height, so it takes the rows at `estimatedRowHeight`, up to this.
   */
  maxHeight: number
  estimatedRowHeight: number
  /** A user-initiated scroll of the list; never fired by `scrollToIndex`. */
  onUserScroll?: () => void
  testID?: string
  ref?: Ref<ModelVirtualListHandle>
}

/** The bounded height a `View all` list takes. */
export const MODEL_LIST_HEIGHT = 420
/** A model row's height before it is measured: the phone touch floor. */
export const MODEL_ROW_ESTIMATE = 44
