import { useVirtualizer } from '@tanstack/react-virtual'
import {
  useCallback,
  useImperativeHandle,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react'

import type { ModelVirtualListProps } from './model-virtual-list-types'

export { MODEL_LIST_HEIGHT, MODEL_ROW_ESTIMATE } from './model-virtual-list-types'

const OVERSCAN = 6

// Keys that scroll the list from a focused row. Space counts only on the scroller itself: on a
// row's button it presses the button.
const SCROLL_KEYS: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

function isEditable(target: EventTarget): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
  )
}

// React bubbles a portal's events (a row's popover) through the list's handlers; the DOM doesn't
// scroll the list for them.
function fromScroller(event: SyntheticEvent<HTMLElement>): boolean {
  return event.target instanceof Node && event.currentTarget.contains(event.target)
}

function trackStyle(totalSize: number): CSSProperties {
  return { position: 'relative', width: '100%', height: totalSize }
}

function rowStyle(start: number): CSSProperties {
  return {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    transform: `translateY(${start}px)`,
  }
}

/** A list of bounded height with its own scroll that mounts only the rows around the view. */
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
  const scrollRef = useRef<HTMLDivElement>(null)
  const getItemKey = useCallback((index: number) => keyOf(items[index]!), [items, keyOf])
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimatedRowHeight,
    getItemKey,
    overscan: OVERSCAN,
  })

  useImperativeHandle(
    ref,
    () => ({
      scrollToIndex: (index) => {
        if (!Number.isInteger(index) || index < 0 || index >= items.length) return
        virtualizer.scrollToIndex(index, { align: 'center' })
      },
    }),
    [items.length, virtualizer],
  )

  // Read from input, not `scroll` events: react-virtual keeps scrolling for frames after its own
  // scrollToIndex, which must not read as the user's.
  const reportUserScroll = (event: SyntheticEvent<HTMLDivElement>) => {
    if (fromScroller(event)) onUserScroll?.()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (isEditable(event.target)) return
    const onScroller = event.target === event.currentTarget
    if (SCROLL_KEYS.has(event.key) || (event.key === ' ' && onScroller)) reportUserScroll(event)
  }
  // A press on the scroller itself, not on a row, is a press on its scrollbar.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) reportUserScroll(event)
  }

  return (
    <div
      ref={scrollRef}
      data-testid={testID}
      // overflow-x-hidden: `overflow-y: auto` alone computes overflow-x to auto, so a row a px too
      // wide would spawn a horizontal scrollbar instead of truncating.
      className="overflow-y-auto overflow-x-hidden"
      style={{ maxHeight }}
      onWheel={reportUserScroll}
      onTouchMove={reportUserScroll}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    >
      <div role="list" style={trackStyle(virtualizer.getTotalSize())}>
        {virtualizer.getVirtualItems().map((row) => (
          <div
            key={row.key}
            ref={virtualizer.measureElement}
            data-index={row.index}
            role="listitem"
            aria-setsize={items.length}
            aria-posinset={row.index + 1}
            style={rowStyle(row.start)}
          >
            {renderItem(items[row.index]!, row.index)}
          </div>
        ))}
      </div>
    </div>
  )
}
