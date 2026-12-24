import type { VirtualItem } from '@tanstack/react-virtual'

// At the top new rows show; below it the row at the top of the view holds still.
const AT_TOP_PX = 1
// lessons-learned/scroll-anchoring-rnweb-tree.md: a correction waits for scroll input and scroll
// events to stop this long, with no finger or scrollbar held.
const REST_MS = 150

/** The scroll offset that keeps the anchor row where it was, given its old and new start. */
export function anchoredScrollTop({
  scrollTop,
  anchorStartBefore,
  anchorStartAfter,
}: {
  scrollTop: number
  anchorStartBefore: number
  anchorStartAfter: number
}): number {
  return Math.max(0, scrollTop + anchorStartAfter - anchorStartBefore)
}

type AnchorRow = { key: string; start: number; end: number }

type ScrollOwnerDeps = {
  /** The scrolling element, or null while it isn't drawn: undrawn, it reads and takes no offset. */
  scroller: () => HTMLElement | null
  /** The key's index in the list now, or -1. */
  indexOf: (key: string) => number
  /** The row at the index as it is measured now, or undefined past either end. */
  rowOf: (index: number) => AnchorRow | undefined
  /** The row at `offset`: the one whose span holds it. */
  rowAt: (offset: number) => AnchorRow | undefined
  /** False while heights measured since the last render wait for the next, which always follows. */
  settled: () => boolean
  /** Whether the row has its real height, not the estimate. */
  isMeasured: (key: string) => boolean
}

/**
 * The list's one scroll corrector. Scrolled down, it keeps the row at the top of the view where it
 * was through inserts and size changes above it; a correction owed mid-gesture lands at rest.
 */
export function createScrollOwner({
  scroller,
  indexOf,
  rowOf,
  rowAt,
  settled,
  isMeasured,
}: ScrollOwnerDeps) {
  let anchor: AnchorRow | null = null
  // How far below the anchor row's start the view's top is.
  let depth = 0
  let owed = 0
  let lastOffset = 0
  let suspended = false
  const touched = new Set<EventTarget>()
  let scrollbarHeld = false
  let lastInputAt = Number.NEGATIVE_INFINITY
  let lastScrollAt = Number.NEGATIVE_INFINITY
  let ownWrite: number | null = null
  let restTimer: ReturnType<typeof setTimeout> | null = null
  let mounted: ReadonlySet<string> = new Set()
  // Mounted by the user's scroll and not measured yet.
  const scrolledIn = new Set<string>()

  const within = (since: number) => performance.now() - since < REST_MS

  function midGesture(): boolean {
    return touched.size > 0 || scrollbarHeld || within(lastInputAt) || within(lastScrollAt)
  }

  function pick(): void {
    const el = scroller()
    if (el === null) return
    lastOffset = el.scrollTop
    anchor = lastOffset <= AT_TOP_PX ? null : (rowAt(lastOffset) ?? null)
    if (anchor === null) owed = 0
    else depth = lastOffset - anchor.start
  }

  /** Moves the anchor's shift since it was last read into what is owed; true if it shifted. */
  function collect(): boolean {
    if (anchor === null) return false
    const index = indexOf(anchor.key)
    const row = rowOf(index)
    if (row === undefined) {
      pick()
      return false
    }
    let held = row
    let shift = row.start - anchor.start
    // A tall row closing can end above the view: held by its start, it would take the rows being
    // read up with it. They hold by the row after it.
    const next = row.end - row.start <= depth ? rowOf(index + 1) : undefined
    if (next !== undefined) {
      held = next
      shift = next.start - anchor.end
      depth -= anchor.end - anchor.start
    }
    owed += shift
    anchor = held
    return Math.abs(shift) >= 1
  }

  function atRest(): void {
    if (restTimer !== null) return
    restTimer = setTimeout(() => {
      restTimer = null
      if (midGesture()) {
        atRest()
        return
      }
      hold()
    }, REST_MS)
  }

  function hold(): void {
    const el = scroller()
    if (el === null || suspended || !settled()) return
    // Nothing is held at the top, which a scroll under a cover can have left.
    if (anchor === null) return pick()
    const before = el.scrollTop
    const clamped = before < lastOffset && before >= el.scrollHeight - el.clientHeight - 1
    // Rows shrinking above can make the browser clamp the offset: that part is already corrected.
    if (clamped && owed < 0) {
      owed = Math.min(0, owed + lastOffset - before)
      ownWrite = before
      lastOffset = before
    }
    // A scroll under a cover sent no event the list could read.
    const unseen = before !== lastOffset
    if (Math.abs(owed) >= 1) {
      if (midGesture()) {
        atRest()
        return
      }
      el.scrollTop = anchoredScrollTop({
        scrollTop: before,
        anchorStartBefore: anchor.start - owed,
        anchorStartAfter: anchor.start,
      })
      const after = el.scrollTop
      lastOffset = after
      if (after !== before) ownWrite = after
      // A pixel's rounding stays owed; what the list's end refused is given up, or it would land as
      // a jump once the user scrolls away from the end.
      const left = owed - (after - before)
      owed = Math.abs(left) < 1 ? left : 0
    }
    // A correction or a clamp can have changed which row is at the top. The rows it brought into
    // view still push the held row as they measure, so it changes hands once they have. After an
    // unseen scroll it changes at once, as after any other.
    if (unseen || el.scrollTop <= AT_TOP_PX || measuredDownTo(anchor.key, el)) pick()
  }

  /** Whether every row in view above `key` has its real height. */
  function measuredDownTo(key: string, el: HTMLElement): boolean {
    const last = indexOf(key)
    const bottom = el.scrollTop + el.clientHeight
    let index = indexOf(rowAt(el.scrollTop)?.key ?? key)
    for (; index < last; index += 1) {
      const row = rowOf(index)
      if (row === undefined || row.start >= bottom) return true
      if (!isMeasured(row.key)) return false
    }
    return true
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
    /** After each render, with its rows' keys. */
    onRender(keys: readonly string[]): void {
      const pushed = collect()
      const scrolling = within(lastScrollAt)
      if (!scrolling) scrolledIn.clear()
      for (const key of keys) {
        // A shift above mounts the rows it reveals in its own render: those count toward it.
        const mounts = !mounted.has(key) && !isMeasured(key)
        if (scrolling && !pushed && mounts) scrolledIn.add(key)
      }
      mounted = new Set(keys)
      hold()
    },
    /** Drawn again or resized: pays what a cover held back, as no render has to follow. */
    onResize(): void {
      hold()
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
     * Each measurement, also one that changes nothing: a row the scroll mounted swaps its estimate
     * for its height once. That shift goes by with the scroll; owed, it would add up over many rows
     * into one jump at rest.
     */
    onMeasure({ index, key }: VirtualItem, delta: number): void {
      if (!scrolledIn.delete(String(key)) || anchor === null) return
      const { key: held, start, end } = anchor
      const at = indexOf(held)
      if (index > at) return
      anchor = { key: held, start: index < at ? start + delta : start, end: end + delta }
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
