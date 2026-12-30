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

type ListRow = Pick<VirtualItem, 'key' | 'start' | 'end'>
type RowKey = ListRow['key']

type ScrollOwnerDeps = {
  /** The scrolling element, or null while it isn't drawn: undrawn, it reads and takes no offset. */
  scroller: () => HTMLElement | null
  /** Every row in order as it is measured now, in an array no later change touches. */
  rows: () => readonly ListRow[]
  /** The row at `offset`: the one whose span holds it. */
  rowAt: (offset: number) => ListRow | undefined
  /** False while heights measured since the last render wait for the next, which always follows. */
  settled: () => boolean
  /** Reads the height of every mounted row. */
  measure: () => void
}

/**
 * The list's one scroll corrector. Scrolled down, it keeps the row at the top of the view where it
 * was through inserts and size changes above it; a correction owed mid-gesture lands at rest.
 */
export function createScrollOwner({ scroller, rows, rowAt, settled, measure }: ScrollOwnerDeps) {
  let anchor: ListRow | null = null
  // How far below the anchor row's start the view's top is: negative for a row further down.
  let depth = 0
  let owed = 0
  // The rows as they were when nothing was owed, and the heights let go by since.
  let unpushed: readonly ListRow[] = []
  const wentBy = new Map<RowKey, number>()
  let lastOffset = 0
  let viewHeight = 0
  let suspended = false
  let takenOver = false
  const touched = new Set<EventTarget>()
  let scrollbarHeld = false
  let lastInputAt = Number.NEGATIVE_INFINITY
  let lastScrollAt = Number.NEGATIVE_INFINITY
  let touchedAt = 0
  let ownWrite: number | null = null
  let restTimer: ReturnType<typeof setTimeout> | null = null
  let mounted: ReadonlySet<RowKey> = new Set()
  // Mounted by the user's scroll and not measured since.
  const scrolledIn = new Set<RowKey>()

  const within = (since: number) => performance.now() - since < REST_MS

  function midGesture(): boolean {
    return touched.size > 0 || scrollbarHeld || within(lastInputAt) || within(lastScrollAt)
  }

  const indexOf = (key: RowKey) => rows().findIndex((row) => row.key === key)

  /**
   * How far what lies below the row was pushed since nothing was owed. Measured at the row's end,
   * so growth inside it counts: that put the reader there. A row that came since counts as not
   * pushed.
   */
  function pushOf({ key, end }: ListRow): number {
    const before = unpushed.find((row) => row.key === key)
    if (before === undefined) return 0
    let push = end - before.end
    for (const row of rows()) {
      push -= wentBy.get(row.key) ?? 0
      if (row.key === key) break
    }
    return push
  }

  /** How much the row itself grew since nothing was owed. */
  function growthOf({ key, start, end }: ListRow): number {
    const before = unpushed.find((row) => row.key === key)
    return before === undefined ? 0 : end - start - (before.end - before.start)
  }

  /** Pushes count from here, as nothing is owed; mid-gesture, a row that came in it stays new. */
  function countPushesFromHere(inGesture: boolean): void {
    const known = new Set(unpushed.map((row) => row.key))
    unpushed = inGesture ? rows().filter((row) => known.has(row.key)) : rows()
    wentBy.clear()
  }

  function pick(): void {
    const el = scroller()
    if (el === null) return
    const held = anchor?.key
    const wentUp = el.scrollTop < lastOffset
    lastOffset = el.scrollTop
    viewHeight = el.clientHeight
    // A pixel down: the last sliver of a row isn't the row being read.
    anchor = lastOffset <= AT_TOP_PX ? null : (rowAt(lastOffset + 1) ?? null)
    if (anchor === null) owed = 0
    else depth = lastOffset - anchor.start
    // A debt is owed to the rows it pushed: scrolled up past them, among what came, it's dropped.
    // On the way down what fills the view came there by itself, so the reader is taken back.
    if (wentUp && anchor !== null && anchor.key !== held && Math.abs(owed) >= 1) {
      const push = pushOf(anchor)
      if (Math.abs(push) < Math.abs(owed)) owed = push
    }
    if (Math.abs(owed) < 1) countPushesFromHere(midGesture())
  }

  /** The first row below `gone` that is still in the list, placed as `gone` was last read. */
  function nextAfter(gone: ListRow): ListRow | undefined {
    const at = unpushed.findIndex((row) => row.key === gone.key)
    const next = unpushed.slice(at + 1).find((row) => indexOf(row.key) >= 0)
    if (at < 0 || next === undefined) return undefined
    const shift = gone.end - unpushed[at]!.end
    return { key: next.key, start: next.start + shift, end: next.end + shift }
  }

  /** Moves the anchor's shift since it was last read into what is owed; true if it shifted. */
  function collect(): boolean {
    if (anchor === null) return false
    const before = indexOf(anchor.key) >= 0 ? anchor : nextAfter(anchor)
    // Nothing below it is left, or its first height, which went by, ended it above the view.
    if (before === undefined || before.end <= anchor.start + depth) {
      pick()
      return false
    }
    depth += anchor.start - before.start
    const index = indexOf(before.key)
    let held = rows()[index]!
    let shift = held.start - before.start
    const next = rows()[index + 1]
    const height = before.end - before.start
    const endsAbove = held.end - held.start <= depth
    const grown = growthOf(before)
    // Its own growth, still owed, put the reader in it: shrinking, it gives the rows below back.
    if (endsAbove && next !== undefined && grown >= 1 && owed >= grown) {
      owed += next.start - before.end
      pick()
      return true
    }
    // A tall row closing can end above the view: held by its start, it would take the rows being
    // read up with it. The row after it holds instead, if it was in view.
    if (endsAbove && next !== undefined && height - depth < viewHeight) {
      held = next
      shift = next.start - before.end
      depth -= height
    }
    // A row still out of the view is brought to its top.
    if (held.end - held.start <= depth || -depth >= viewHeight) {
      shift -= depth
      depth = 0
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
    // Moved with no event read: a scroll under a cover, or a clamp with nothing owed.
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
    // A correction or clamp can change the top row. Rows it brings into view push the held one as
    // they mount, so it changes hands once they have; after an unseen move, at once, as on scroll.
    if (unseen || el.scrollTop <= AT_TOP_PX || mountedDownTo(anchor.key, el)) pick()
  }

  /** Whether every row in view above `key` is mounted, so has its real height. */
  function mountedDownTo(key: RowKey, el: HTMLElement): boolean {
    const bottom = el.scrollTop + el.clientHeight
    const from = indexOf(rowAt(el.scrollTop)?.key ?? key)
    return rows()
      .slice(from, indexOf(key))
      .every((row) => row.start >= bottom || mounted.has(row.key))
  }

  function endTouch(event: Event): void {
    const { currentTarget: target, targetTouches } = event as TouchEvent
    // Another finger's, on an element inside this one's, bubbles through here too.
    if (target === null || event.target !== target || targetTouches.length > 0) return
    touched.delete(target)
    target.removeEventListener('touchend', endTouch)
    target.removeEventListener('touchcancel', endTouch)
    // A tap scrolled nothing, so what it presses is corrected at once.
    if (lastScrollAt >= touchedAt) lastInputAt = performance.now()
    atRest()
  }

  return {
    /** After each render, with its rows' keys. `kept` ones are mounted wherever the scroll is. */
    onRender(keys: readonly RowKey[], kept: ReadonlySet<RowKey> = new Set()): void {
      const pushed = collect()
      const scrolling = within(lastScrollAt)
      if (!scrolling) scrolledIn.clear()
      for (const key of keys) {
        // A shift above mounts the rows it reveals in its own render: those count toward it.
        if (scrolling && !pushed && !mounted.has(key) && !kept.has(key)) scrolledIn.add(key)
      }
      mounted = new Set(keys)
      measure()
      hold()
    },
    /** Drawn again or resized: pays what a cover held back, ahead of the render that follows. */
    onResize(): void {
      hold()
    },
    onScroll(): void {
      const el = scroller()
      if (el === null) return
      const own = ownWrite !== null && Math.abs(el.scrollTop - ownWrite) < 1
      ownWrite = null
      if (own || suspended) return
      lastScrollAt = performance.now()
      collect()
      pick()
    },
    markInput(): void {
      lastInputAt = performance.now()
      takenOver = true
    },
    /** The touch's end is heard on `target`: once its row unmounts, it no longer bubbles here. */
    holdTouch(target: EventTarget): void {
      touchedAt = performance.now()
      touched.add(target)
      target.addEventListener('touchend', endTouch)
      target.addEventListener('touchcancel', endTouch)
    },
    holdScrollbar(): void {
      scrollbarHeld = true
      takenOver = true
    },
    releaseScrollbar(): void {
      if (!scrollbarHeld) return
      scrollbarHeld = false
      lastInputAt = performance.now()
      atRest()
    },
    /**
     * Each measurement, also one that changes nothing. A row the scroll mounted had an estimate or
     * an old height: owed, those shifts would add up to a jump at rest, so they go by. So does any
     * height below the row held: it is never owed, so the rows under it weren't pushed by it.
     */
    onMeasure({ index, key }: Pick<VirtualItem, 'index' | 'key'>, delta: number): void {
      const first = scrolledIn.delete(key)
      if (anchor === null || (delta === 0 && !first)) return
      const { key: held, start, end } = anchor
      const at = indexOf(held)
      const below = at >= 0 && index > at
      if (!first && !below) return
      wentBy.set(key, (wentBy.get(key) ?? 0) + delta)
      if (index > at) return
      anchor = { key: held, start: index < at ? start + delta : start, end: end + delta }
    },
    /** While suspended a programmatic scroll owns the offset; resuming re-reads the anchor. */
    suspend(value: boolean): void {
      // Resuming twice would forgive what was owed since the first.
      if (value === suspended) return
      suspended = value
      takenOver = false
      owed = 0
      if (value) return
      countPushesFromHere(false)
      pick()
    },
    /** Whether the user has scrolled, or taken the scrollbar, since the list was suspended. */
    isTakenOver: () => takenOver,
    dispose(): void {
      if (restTimer !== null) clearTimeout(restTimer)
      restTimer = null
    },
  }
}
