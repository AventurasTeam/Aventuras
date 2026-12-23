import {
  defaultRangeExtractor,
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

import { anchoredScrollTop } from './row-list-anchor'
import { rowExpansion, type HubRowListProps } from './row-list-shared'

export type { HubRowListProps, RowExpansion } from './row-list-shared'

// A collapsed row before it measures.
const ROW_ESTIMATE = 44
const OVERSCAN = 6
// At the top new rows show; below it the row at the top of the view holds still.
const AT_TOP_PX = 1
// lessons-learned/scroll-anchoring-rnweb-tree.md: a correction waits for scroll input and scroll
// events to stop this long, with no finger or scrollbar held.
const REST_MS = 150
// About two seconds: a focus that can't be reached still ends.
const FOCUS_MAX_FRAMES = 120
const FOCUS_STABLE_FRAMES = 2
const FOCUS_REISSUE_FRAMES = 15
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
type AnchorRow = { key: string; start: number }

// The cache is rebuilt lazily: reading the total rebuilds it from the latest measurements first.
function measuredStart(virtualizer: RowVirtualizer, index: number): number | undefined {
  virtualizer.getTotalSize()
  return virtualizer.measurementsCache[index]?.start
}

function rowTopInView(scroller: HTMLElement, virtualizer: RowVirtualizer, index: number): boolean {
  const start = measuredStart(virtualizer, index)
  if (start === undefined || scroller.querySelector(`[data-index="${index}"]`) === null) {
    return false
  }
  return start >= scroller.scrollTop - 1 && start < scroller.scrollTop + scroller.clientHeight
}

type ScrollOwnerDeps = {
  scroller: () => HTMLElement | null
  /** The key's index in the list now, or -1. */
  indexOf: (key: string) => number
  startOf: (index: number) => number | undefined
  /** The row at `offset`: the one whose span holds it. */
  rowAt: (offset: number) => AnchorRow | undefined
}

/**
 * The list's one scroll corrector. Scrolled down, it keeps the row at the top of the view where it
 * was through inserts and size changes above it; a correction owed mid-gesture lands at rest.
 */
function createScrollOwner({ scroller, indexOf, startOf, rowAt }: ScrollOwnerDeps) {
  let anchor: AnchorRow | null = null
  let owed = 0
  let lastOffset = 0
  let suspended = false
  const touched = new Set<EventTarget>()
  let scrollbarHeld = false
  let lastInputAt = Number.NEGATIVE_INFINITY
  let lastScrollAt = Number.NEGATIVE_INFINITY
  let ownWrite: number | null = null
  let restTimer: ReturnType<typeof setTimeout> | null = null
  const seen = new Set<string>()
  // Mounted by the user's scroll and not measured yet.
  const scrolledIn = new Set<string>()

  const within = (since: number) => performance.now() - since < REST_MS

  function midGesture(): boolean {
    return touched.size > 0 || scrollbarHeld || within(lastInputAt) || within(lastScrollAt)
  }

  function pick(): void {
    const el = scroller()
    lastOffset = el?.scrollTop ?? 0
    anchor = el === null || el.scrollTop <= AT_TOP_PX ? null : (rowAt(el.scrollTop) ?? null)
    if (anchor === null) owed = 0
  }

  /** Moves the anchor's shift since it was last read into what is owed; true if it shifted. */
  function collect(): boolean {
    if (anchor === null) return false
    const start = startOf(indexOf(anchor.key))
    if (start === undefined) {
      pick()
      return false
    }
    const shift = start - anchor.start
    owed += shift
    anchor = { key: anchor.key, start }
    return Math.abs(shift) >= 1
  }

  function atRest(): void {
    if (restTimer !== null) return
    restTimer = setTimeout(() => {
      restTimer = null
      if (midGesture()) atRest()
      else hold()
    }, REST_MS)
  }

  function hold(): void {
    const el = scroller()
    if (el === null || anchor === null || suspended) return
    // An anchor exists only once scrolled down: back at the top, the user went there.
    if (el.scrollTop <= AT_TOP_PX) {
      pick()
      return
    }
    const before = el.scrollTop
    const clamped = before < lastOffset && before >= el.scrollHeight - el.clientHeight - 1
    // Rows shrinking above can leave the browser to clamp the offset: that part is already corrected.
    if (clamped && owed < 0) {
      owed = Math.min(0, owed + lastOffset - before)
      ownWrite = before
      lastOffset = before
    }
    if (Math.abs(owed) < 1) return
    if (midGesture()) {
      atRest()
      return
    }
    el.scrollTop = anchoredScrollTop({
      scrollTop: before,
      anchorStartBefore: anchor.start - owed,
      anchorStartAfter: anchor.start,
    })
    lastOffset = el.scrollTop
    if (lastOffset !== before) ownWrite = lastOffset
    // A pixel's rounding stays owed; what the list's end refused is given up, or it would land as a
    // jump once the user scrolls away from the end.
    const left = owed - (lastOffset - before)
    owed = Math.abs(left) < 1 ? left : 0
  }

  function endTouch(event: Event): void {
    const { currentTarget: target, targetTouches } = event as TouchEvent
    if (target === null || targetTouches.length > 0) return
    touched.delete(target)
    target.removeEventListener('touchend', endTouch)
    target.removeEventListener('touchcancel', endTouch)
    lastInputAt = performance.now()
    atRest()
  }

  return {
    /** After each render, with its rows' keys; `settled` once the track has their measured heights. */
    onRender(keys: readonly string[], settled: boolean): void {
      const pushed = collect()
      const scrolling = within(lastScrollAt)
      if (!scrolling) scrolledIn.clear()
      for (const key of keys) {
        // A shift above mounts the rows it reveals in its own render: those count toward it.
        if (scrolling && !pushed && !seen.has(key)) scrolledIn.add(key)
        seen.add(key)
      }
      if (settled) hold()
    },
    onScroll(): void {
      const el = scroller()
      if (el === null) return
      const own = ownWrite !== null && Math.abs(el.scrollTop - ownWrite) < 1
      ownWrite = null
      if (own) return
      lastScrollAt = performance.now()
      if (suspended) return
      collect()
      pick()
      if (Math.abs(owed) >= 1) atRest()
    },
    markInput(): void {
      lastInputAt = performance.now()
    },
    /** The touch's end is heard on `target`: once its row unmounts, it no longer bubbles here. */
    holdTouch(target: EventTarget): void {
      touched.add(target)
      target.addEventListener('touchend', endTouch)
      target.addEventListener('touchcancel', endTouch)
    },
    holdScrollbar(): void {
      scrollbarHeld = true
    },
    releaseScrollbar(): void {
      if (!scrollbarHeld) return
      scrollbarHeld = false
      lastInputAt = performance.now()
      atRest()
    },
    /**
     * A row the scroll mounted swaps its estimate for its height. That shift goes by with the scroll;
     * owed, it would add up over many rows into one jump at rest.
     */
    onSizeChange({ index, key }: VirtualItem, delta: number): void {
      if (!scrolledIn.delete(String(key)) || anchor === null) return
      if (index < indexOf(anchor.key)) anchor = { key: anchor.key, start: anchor.start + delta }
    },
    /** While suspended a programmatic scroll owns the offset; resuming re-reads the anchor. */
    suspend(value: boolean): void {
      suspended = value
      owed = 0
      if (!value) pick()
    },
    dispose(): void {
      if (restTimer !== null) clearTimeout(restTimer)
      restTimer = null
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
  // TanStack Virtual's instance mutates in place; compiled memos keyed on it would go stale.
  'use no memo'
  const scrollRef = useRef<HTMLDivElement>(null)
  const routeFocused = useIsRouteFocused()
  const latest = useRef({ items, keyOf, onFocusDone })
  const [focusedKey, setFocusedKey] = useState<string | null>(null)
  // The last row to close stays mounted too: unmounted at once, it would keep its open height and
  // shift the view when it next mounts.
  const [open, setOpen] = useState({ key: expandedId, closed: expandedId })
  if (open.key !== expandedId) setOpen({ key: expandedId, closed: open.key })

  // The focus row, the open row and the row holding DOM focus stay mounted when scrolled away.
  const kept = new Set<number>()
  for (const key of [focusId, expandedId, open.closed, focusedKey]) {
    if (key == null) continue
    const index = items.findIndex((item) => keyOf(item) === key)
    if (index >= 0) kept.add(index)
  }
  // Measured heights keyed as the rows are, so a row landing above keeps the others' heights.
  const getItemKey = useCallback((index: number) => keyOf(items[index]!), [items, keyOf])
  const virtualizer = useVirtualizer<HTMLDivElement, Element>({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    getItemKey,
    overscan: OVERSCAN,
    rangeExtractor: (range: Range) => {
      const indexes = defaultRangeExtractor(range)
      const extra = [...kept].filter((index) => !indexes.includes(index))
      return extra.length === 0 ? indexes : [...indexes, ...extra].sort((a, b) => a - b)
    },
  })

  const [owner] = useState(() =>
    createScrollOwner({
      scroller: () => scrollRef.current,
      indexOf: (key) => {
        const { items: current, keyOf: keyOfItem } = latest.current
        return current.findIndex((item) => keyOfItem(item) === key)
      },
      startOf: (index) => measuredStart(virtualizer, index),
      rowAt: (offset) => {
        const row = virtualizer.getVirtualItemForOffset(offset)
        return row === undefined ? undefined : { key: String(row.key), start: row.start }
      },
    }),
  )

  // The owner is the one corrector: TanStack's own size-change correction would fight it.
  useLayoutEffect(() => {
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (row, delta) => {
      owner.onSizeChange(row, delta)
      return false
    }
  }, [virtualizer, owner])

  const rows = virtualizer.getVirtualItems()
  const totalSize = virtualizer.getTotalSize()
  useLayoutEffect(() => {
    latest.current = { items, keyOf, onFocusDone }
    // A row measured in this commit re-renders the list at once: until then the track is stale.
    const settled = virtualizer.getTotalSize() === totalSize
    owner.onRender(
      rows.map((row) => String(row.key)),
      settled,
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
    let target = -1
    let handle = 0
    const step = () => {
      const scrollerEl = scrollRef.current
      const index = indexOfFocus()
      if (scrollerEl === null || index < 0 || frame >= FOCUS_MAX_FRAMES) {
        finish()
        return
      }
      // A row inserted above moves the target's index; an unmeasured target may need a re-aim.
      if (index !== target || (stable === 0 && frame % FOCUS_REISSUE_FRAMES === 0)) {
        target = index
        virtualizer.scrollToIndex(index, { align: 'start' })
      }
      stable = rowTopInView(scrollerEl, virtualizer, index) ? stable + 1 : 0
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
      onKeyDown={onKeyDown}
      // A press on the scroller itself, not on a row, is a press on its scrollbar.
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) owner.holdScrollbar()
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div role="list" style={trackStyle(totalSize)}>
        {rows.map((row) => {
          const item = items[row.index]!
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
              {renderRow(item, rowExpansion(keyOf(item), expandedId, onExpandedChange))}
            </div>
          )
        })}
      </div>
      {footer}
    </div>
  )
}
