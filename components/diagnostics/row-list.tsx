import {
  defaultRangeExtractor,
  measureElement,
  observeElementOffset,
  observeElementRect,
  useVirtualizer,
  type Range,
  type VirtualItem,
  type Virtualizer,
} from '@tanstack/react-virtual'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { sameMembers } from '@/lib/same-members'

import { createScrollOwner } from './row-list-anchor'
import { ListRow, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// A collapsed row before it measures.
const ROW_ESTIMATE = 44
const OVERSCAN = 6
// About two seconds: a focus that can't be reached still ends.
const FOCUS_MAX_FRAMES = 120
const FOCUS_STABLE_FRAMES = 2
// The engine's anchoring skips RN-Web trees, and a second corrector would fight this one.
const SCROLLER_STYLE: CSSProperties = { overflowAnchor: 'none' }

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

function rowIndexOf({ target, currentTarget }: FocusEvent<HTMLDivElement>): number | null {
  const row = target instanceof Element ? target.closest('[data-index]') : null
  return row !== null && currentTarget.contains(row) ? Number(row.getAttribute('data-index')) : null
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

type RowVirtualizer = Virtualizer<HTMLDivElement, Element>

// The cache is rebuilt lazily: reading the total rebuilds it from the latest measurements first.
function measuredRows(virtualizer: RowVirtualizer): readonly VirtualItem[] {
  virtualizer.getTotalSize()
  return virtualizer.measurementsCache
}

// React renders an observer's new height after the paint, so every mounted row measures in the
// commit: also one out of view, whose height can change twice between two of the observer's turns.
function measureMountedRows(virtualizer: RowVirtualizer): void {
  for (const { index, key } of virtualizer.getVirtualItems()) {
    const element = virtualizer.elementsCache.get(key)
    if (element === undefined) continue
    const height = virtualizer.options.measureElement(element, undefined, virtualizer)
    virtualizer.resizeItem(index, height)
  }
}

// The web stack hides a covered screen with `display: none`, which leaves it no box.
function isDrawn(element: Element): boolean {
  return element.getClientRects().length > 0
}

function rowTopInView(scroller: HTMLElement, virtualizer: RowVirtualizer, index: number): boolean {
  const start = measuredRows(virtualizer)[index]?.start
  if (start === undefined || scroller.querySelector(`[data-index="${index}"]`) === null) {
    return false
  }
  return start >= scroller.scrollTop - 1 && start < scroller.scrollTop + scroller.clientHeight
}

type OpenRows = {
  keys: readonly string[]
  /** Those that closed at the last change. */
  closed: readonly string[]
}

/** Fills its parent, which gives it a bounded height. Rows keep their place for inserts above. */
export function HubRowList<T>({
  items,
  keyOf,
  renderRow,
  expandedId,
  onExpandedChange,
  openKeys,
  focusId,
  onFocusDone,
  footer,
}: HubRowListProps<T>): ReactElement {
  // TanStack Virtual's instance mutates in place; compiled memos keyed on it would go stale.
  'use no memo'
  const scrollRef = useRef<HTMLDivElement>(null)
  const routeFocused = useIsRouteFocused()
  const latest = useRef({ items, keyOf, onExpandedChange, onFocusDone })
  const renderedRows = useRef<readonly VirtualItem[] | null>(null)
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  const openNow: readonly string[] = openKeys ?? (expandedId == null ? [] : [expandedId])
  // The last rows to close stay mounted too: unmounted at once, they would keep their open height.
  const [open, setOpen] = useState<OpenRows>({ keys: openNow, closed: [] })
  // By member: the array can be a new one with every render.
  if (!sameMembers(open.keys, openNow)) {
    setOpen({ keys: openNow, closed: open.keys.filter((key) => !openNow.includes(key)) })
  }

  // Kept rows stay mounted when scrolled away.
  const kept = new Set(
    [focusId, focusedKey, ...openNow, ...open.closed].filter((key) => key != null),
  )
  const keptIndexes = items.flatMap((item, index) => (kept.has(keyOf(item)) ? [index] : []))
  // Measured heights keyed as the rows are, so a row landing above keeps the others' heights.
  const getItemKey = useCallback((index: number) => keyOf(items[index]!), [items, keyOf])
  const virtualizer = useVirtualizer<HTMLDivElement, Element>({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    // An undrawn list reads 0 for both: it keeps the size and the offset it had, so its rows are
    // there in the first frame it's back.
    observeElementRect: (instance, onRect) => {
      let covered = false
      return observeElementRect(instance, (rect) => {
        const element = instance.scrollElement
        const uncovered = covered
        covered = element === null || !isDrawn(element)
        if (element === null || covered) return
        owner.onResize()
        // No event tells of a scroll the cover hid.
        if (uncovered) instance.scrollOffset = element.scrollTop
        onRect(rect)
        // Flushed, as TanStack does while scrolling: a plain render comes after the paint.
        if (uncovered) instance.options.onChange(instance, true)
      })
    },
    observeElementOffset: (instance, onOffset) =>
      observeElementOffset(instance, (_offset, isScrolling) => {
        const element = instance.scrollElement
        const drawn = element !== null && isDrawn(element)
        // Read now: the scroll's end repeats the offset of its last event, which can be that 0.
        onOffset(drawn ? element.scrollTop : (instance.scrollOffset ?? 0), isScrolling)
      }),
    measureElement: (element, entry, instance) => {
      const row = measuredRows(instance)[instance.indexFromElement(element)]
      // An undrawn row reports height 0: it keeps the height it had.
      if (!isDrawn(element)) return row?.size ?? ROW_ESTIMATE
      const height = measureElement(element, entry, instance)
      if (row !== undefined) owner.onMeasure(row, height - row.size)
      return height
    },
    getItemKey,
    overscan: OVERSCAN,
    rangeExtractor: (range: Range) => {
      const indexes = defaultRangeExtractor(range)
      const extra = keptIndexes.filter((index) => !indexes.includes(index))
      return extra.length === 0 ? indexes : [...indexes, ...extra].sort((a, b) => a - b)
    },
  })

  const [owner] = useState(() =>
    createScrollOwner({
      scroller: () => {
        const element = scrollRef.current
        return element !== null && isDrawn(element) ? element : null
      },
      rows: () => measuredRows(virtualizer),
      rowAt: (offset) => virtualizer.getVirtualItemForOffset(offset),
      settled: () => measuredRows(virtualizer) === renderedRows.current,
      measure: () => measureMountedRows(virtualizer),
    }),
  )

  // The owner is the one corrector: TanStack's own size-change correction would fight it.
  useLayoutEffect(() => {
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false
  }, [virtualizer])

  // A row that closes while a filter hides it isn't there to measure, so it would come back with
  // its open height.
  const closedAway = useRef(new Set<string>())
  const { closed } = open
  useLayoutEffect(() => {
    for (const key of closed) closedAway.current.add(key)
  }, [closed])

  const rows = virtualizer.getVirtualItems()
  const totalSize = virtualizer.getTotalSize()
  const allRows = virtualizer.measurementsCache
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onExpandedChange, onFocusDone }
    // The virtualizer rebuilds this list on any new height, so a stale one means a render to come.
    renderedRows.current = allRows
    for (const key of closedAway.current) {
      const index = items.findIndex((item) => keyOf(item) === key)
      if (index < 0) continue
      closedAway.current.delete(key)
      if (!rows.some((row) => row.key === key)) virtualizer.resizeItem(index, ROW_ESTIMATE)
    }
    owner.onRender(
      rows.map((row) => row.key),
      kept,
    )
  })

  // A scrollbar drag can end outside the scroller.
  useEffect(() => {
    const release = () => owner.releaseScrollbar()
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      owner.dispose()
    }
  }, [owner])

  useEffect(() => {
    if (focusId == null || !routeFocused) return
    const indexOfFocus = () => {
      const { items: current, keyOf: keyOfItem } = latest.current
      return current.findIndex((item) => keyOfItem(item) === focusId)
    }
    if (indexOfFocus() < 0) {
      latest.current.onFocusDone?.()
      return
    }
    const finish = () => {
      owner.suspend(false)
      latest.current.onFocusDone?.()
    }
    owner.suspend(true)
    let frame = 0
    let stable = 0
    let handle = 0
    const step = () => {
      const scrollerEl = scrollRef.current
      const index = indexOfFocus()
      const ended = index < 0 || owner.isTakenOver() || frame >= FOCUS_MAX_FRAMES
      if (scrollerEl === null || ended) {
        finish()
        return
      }
      // Aimed anew each frame, as rows above land or take their heights. TanStack's own scroll to
      // an index would go on for seconds after the row is reached, against the user.
      const aim = virtualizer.getOffsetForIndex(index, 'start')?.[0] ?? scrollerEl.scrollTop
      const moved = Math.abs(scrollerEl.scrollTop - aim) >= 1
      if (moved) scrollerEl.scrollTop = aim
      stable = !moved && rowTopInView(scrollerEl, virtualizer, index) ? stable + 1 : 0
      if (stable >= FOCUS_STABLE_FRAMES) {
        finish()
        return
      }
      frame += 1
      handle = requestAnimationFrame(step)
    }
    handle = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(handle)
      owner.suspend(false)
    }
  }, [focusId, routeFocused, owner, virtualizer])

  // Stable, so a row renders for its own changes alone.
  const changeExpanded = useCallback(
    (id: string | null) => latest.current.onExpandedChange?.(id),
    [],
  )
  const singleOpen = expandedId !== undefined && onExpandedChange !== undefined

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!fromScroller(event) || isEditable(event.target)) return
    const onScroller = event.target === event.currentTarget
    if (SCROLL_KEYS.has(event.key) || (event.key === ' ' && onScroller)) owner.markInput()
  }
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const index = rowIndexOf(event)
    const item = index === null ? undefined : items[index]
    if (item !== undefined) setFocusedKey(keyOf(item))
  }
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    // No next target when the window loses focus: the element keeps it, so its row stays.
    if (next instanceof Node && !event.currentTarget.contains(next)) setFocusedKey(null)
  }

  return (
    <div
      ref={scrollRef}
      // overflow-x-hidden: `overflow-y: auto` alone computes overflow-x to auto, so a row a px too
      // wide would spawn a horizontal scrollbar instead of truncating.
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      style={SCROLLER_STYLE}
      onScroll={owner.onScroll}
      onWheel={(event) => {
        if (fromScroller(event)) owner.markInput()
      }}
      onTouchStart={(event) => {
        if (fromScroller(event)) owner.holdTouch(event.target)
      }}
      onTouchMove={(event) => {
        if (fromScroller(event)) owner.markInput()
      }}
      onKeyDown={onKeyDown}
      // A press on the scroller itself, not on a row, is on its scrollbar; or on the blank space
      // under a short list, where nothing is held.
      onPointerDown={(event) => {
        if (event.button === 0 && event.target === event.currentTarget) owner.holdScrollbar()
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div role="list" style={trackStyle(totalSize)}>
        {rows.map((row) => {
          const item = items[row.index]!
          const key = keyOf(item)
          return (
            <div
              key={row.key}
              ref={virtualizer.measureElement}
              data-index={row.index}
              role="listitem"
              aria-setsize={items.length}
              aria-posinset={row.index + 1}
              style={rowStyle(row.start)}
            >
              <ListRow
                rowKey={key}
                item={item}
                expanded={singleOpen ? key === expandedId : undefined}
                onExpandedChange={changeExpanded}
                renderRow={renderRow}
              />
            </div>
          )
        })}
      </div>
      {footer}
    </div>
  )
}
