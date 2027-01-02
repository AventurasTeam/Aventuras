// lib/reader-scroll/arbiter.ts
import { createAutoscrollMachine, type AutoscrollState } from './autoscroll'
import { WHEEL_CHAIN_GAP_MS } from './landing'
import { isScrollbarPress } from './scroll-gestures'

// Non-programmatic scroll events this far apart, with no active contact, are a reader at rest.
export const REST_MS = 150
export const NEAR_BOTTOM_THRESHOLD_PX = 20
export const JUMP_TO_BOTTOM_SETTLE_MS = 500

export type ScrollWriteOwner = 'autoscroll' | 'bottomPin' | 'landing' | 'anchor' | 'editorReveal'

export type ScrollEventOutcome = {
  isEcho: boolean
  echoOwner: ScrollWriteOwner | null
  armScrollQuiesce: boolean
  clearAnchorMemo: boolean
  syncJumpButton: boolean
}

export type GestureBreakOutcome = {
  stopBottomPin: boolean
  stopLanding: boolean
  stopAnchorHold: boolean
}

export type WheelOutcome = GestureBreakOutcome & {
  armWheelChain: boolean
}

export type PointerDownOutcome = GestureBreakOutcome & {
  interrupted: boolean
}

export type StreamUpdateAction = 'none' | 'autoscrollWrite' | 'startBottomPin' | 'syncJumpButton'

export type ShrinkAction = 'none' | 'editorReveal' | 'startBottomPin'

export type GrowAction = 'none' | 'editorReveal'

export type RestFlushPlan =
  | { kind: 'skip' }
  | { kind: 'editorReveal' }
  | { kind: 'startBottomPin' }
  | { kind: 'proceed'; catchUpAutoscroll: boolean }

type PendingRepin = {
  scrollTopAtTrigger: number
  unconditional?: boolean
}

type ReaderReading = {
  scrollTop: number
  distanceFromBottomPx: number
  height: number
  /** What the rows wrap by; text that grows as it changes has wrapped anew. */
  wrap: string
  /** What stands below the reply before: the turn's own row at the tail, or its streaming card. */
  ownRows: boolean
}

/**
 * Unified scroll-policy, rest, and write-priority arbiter for the reader document
 * (reader-document.md → Entry list). Pure state machine: callers own DOM reads/writes and timers.
 */
export type ScrollArbiter = {
  /** Active touch contact or primary-button non-touch scrollbar drag; blocks every write. */
  readonly contactActive: boolean
  /** Active contact or non-programmatic scroll momentum; blocks unsolicited writes. */
  readonly midGesture: boolean
  readonly scrollQuiescent: boolean
  readonly wheelChainActive: boolean
  /** A jump (entry landing or slice-swap bottom jump) is pending or running. */
  readonly hasActiveJump: boolean
  readonly landingRunning: boolean
  readonly bottomPinActive: boolean
  /** A running landing or bottom pin owns the viewport; pauses jump-button visibility sync. */
  readonly ownsViewport: boolean
  readonly autoscrollState: AutoscrollState
  readonly streamActive: boolean
  readonly lastDistance: number

  recordProgrammaticWrite(scrollTop: number, owner: ScrollWriteOwner): void
  autoscrollApplied(distanceFromBottomPx: number): void
  /** Where the reader stands, read just before each commit that changes the content. */
  onBeforeCommit(reading: ReaderReading): void
  /** The text's height, whenever it may have changed, so that a re-wrap is told from new rows. */
  onContentMeasured(contentPx: number, wrap: string): void
  onScroll(reading: ReaderReading): ScrollEventOutcome
  onScrollQuiesced(): void

  onTouchStart(touchCount: number): void
  onTouchMove(touchCount: number): GestureBreakOutcome
  onTouchEnd(touchCount: number): { armRest: boolean }
  onPointerDown(press: {
    onScroller: boolean
    offsetX: number
    clientWidth: number
    overflows: boolean
    button: number
    pointerType: string
  }): PointerDownOutcome
  onScrollbarDragEnd(): { armRest: boolean }
  onWheel(input: { timeStamp: number; deltaY: number }): WheelOutcome
  onWheelChainExpired(): void
  onScrollKey(input: { upward: boolean }): GestureBreakOutcome

  onBranchChange(): void
  onHasNewerChange(hasNewer: boolean): void
  onJumpPending(): void
  onLandingStarted(): { rearmWheelChain: boolean }
  onLandingStopped(): void
  onPendingBottomSet(): void
  onPendingBottomCleared(): void
  onBottomPinStarted(): void
  onBottomPinStopped(): void
  onSmoothJumpToBottom(input: { now: number }): void
  onLandAtBottom(input: { now: number }): void

  onStreamUpdate(input: {
    streaming: boolean
    hasNewer: boolean
    reachedTail: boolean
    leftTail: boolean
    now: number
    scrollTop: number
  }): StreamUpdateAction
  onViewportShrink(input: {
    hasFocusedEditor: boolean
    hasNewer: boolean
    distanceBeforePx: number
    scrollTop: number
  }): ShrinkAction
  /** The inline editor took focus, or a press in its text came back to it after a scroll. */
  onEditorEntered(): void
  onViewportGrow(input: { hasFocusedEditor: boolean; scrollTop: number }): GrowAction
  onChapterBreakMounted(input: {
    hasNewer: boolean
    preBreakDistancePx: number
    scrollTop: number
  }): 'none' | 'startBottomPin'

  planRestFlush(input: {
    laidOut: boolean
    scrollTop: number
    distanceFromBottomPx: number
    hasNewer: boolean
    hasFocusedEditor: boolean
  }): RestFlushPlan
}

export function createScrollArbiter(): ScrollArbiter {
  const autoscroll = createAutoscrollMachine()
  let activeTouches = 0
  let touchInterrupted = false
  let scrollbarDragActive = false
  let scrollQuiescent = true
  let wheelChainActive = false
  let lastWheelAt = Number.NEGATIVE_INFINITY
  let lastWheelSign = 0

  let pendingWrite: { scrollTop: number; owner: ScrollWriteOwner } | null = null
  let pendingRepin: PendingRepin | null = null
  let pendingEditorReveal = false
  // A gesture or a jump moved the reader since the inline editor was last entered.
  let editorLeft = false
  let smoothJumpCatchUp = false

  let landingState: 'none' | 'pending' | 'running' = 'none'
  let pendingBottom = false
  let bottomPinActive = false
  let streamActive = false
  // How far off the bottom the reader stands, less what has come between the two since they last
  // moved through nobody's act on the text: the turn's own rows, which a scroll event a frame late
  // would count, a smaller view (the keyboard, the strip) and the rows a narrower one wrapped.
  let lastDistance = 0
  let heightAtMove = 0
  let lastWrap = ''
  let lastContentPx = 0
  // Less than nothing once the rows wrap into fewer lines than where the reader last moved.
  let rewrapPx = 0
  // Null once the bottom it was measured against is gone: the next reading counts afresh.
  let lastDistanceTop: number | null = null
  let pendingJumpAt = Number.NEGATIVE_INFINITY

  const isContactActive = () => activeTouches > 0 || scrollbarDragActive
  const isMidGesture = () => isContactActive() || !scrollQuiescent
  const hasActiveJump = () => landingState !== 'none' || pendingBottom
  const ownsViewport = () => landingState === 'running' || bottomPinActive

  const leaveEditor = () => {
    pendingEditorReveal = false
    editorLeft = true
  }

  const clearDeferred = () => {
    pendingRepin = null
    leaveEditor()
    smoothJumpCatchUp = false
    pendingJumpAt = Number.NEGATIVE_INFINITY
  }

  const interruptAutoscroll = () => {
    clearDeferred()
    autoscroll.userInterrupted()
  }

  const measureContent = (contentPx: number, wrap: string) => {
    if (wrap !== lastWrap) rewrapPx += contentPx - lastContentPx
    lastWrap = wrap
    lastContentPx = contentPx
  }

  const readPosition = (reading: ReaderReading) => {
    const { scrollTop, distanceFromBottomPx, height, ownRows } = reading
    measureContent(scrollTop + height + distanceFromBottomPx, reading.wrap)
    const moved = lastDistanceTop == null || Math.abs(scrollTop - lastDistanceTop) >= 1
    if (moved) {
      lastDistanceTop = scrollTop
      heightAtMove = height
      rewrapPx = 0
    }
    const shrunkPx = Math.max(0, heightAtMove - height)
    const distance = distanceFromBottomPx - shrunkPx - Math.max(0, rewrapPx)
    lastDistance = moved || !ownRows ? distance : Math.min(lastDistance, distance)
  }

  return {
    get contactActive() {
      return isContactActive()
    },
    get midGesture() {
      return isMidGesture()
    },
    get scrollQuiescent() {
      return scrollQuiescent
    },
    get wheelChainActive() {
      return wheelChainActive
    },
    get hasActiveJump() {
      return hasActiveJump()
    },
    get landingRunning() {
      return landingState === 'running'
    },
    get bottomPinActive() {
      return bottomPinActive
    },
    get ownsViewport() {
      return ownsViewport()
    },
    get autoscrollState() {
      return autoscroll.state
    },
    get streamActive() {
      return streamActive
    },
    get lastDistance() {
      return lastDistance
    },

    recordProgrammaticWrite(scrollTop, owner) {
      pendingWrite = { scrollTop, owner }
      // The anchor rule keeps the reader in place: scrollTop moves, where they stand doesn't.
      if (owner === 'anchor' && lastDistanceTop != null) lastDistanceTop = scrollTop
    },

    autoscrollApplied(distanceFromBottomPx) {
      autoscroll.autoscrollApplied({ distanceFromBottomPx })
    },

    onBeforeCommit(reading) {
      readPosition(reading)
    },

    onContentMeasured: measureContent,

    onScroll(reading) {
      const { scrollTop } = reading
      const expected = pendingWrite
      pendingWrite = null
      if (expected != null && Math.abs(scrollTop - expected.scrollTop) < 1) {
        if (expected.owner === 'anchor') {
          return {
            isEcho: true,
            echoOwner: 'anchor',
            armScrollQuiesce: false,
            clearAnchorMemo: false,
            syncJumpButton: !ownsViewport(),
          }
        }
        readPosition(reading)
        return {
          isEcho: true,
          echoOwner: expected.owner,
          armScrollQuiesce: false,
          clearAnchorMemo: true,
          syncJumpButton: !ownsViewport(),
        }
      }

      scrollQuiescent = false
      readPosition(reading)
      if (landingState === 'running') {
        autoscroll.userInterrupted()
      } else if (!smoothJumpCatchUp) {
        autoscroll.userScrolled({ distanceFromBottomPx: lastDistance })
      }
      return {
        isEcho: false,
        echoOwner: null,
        armScrollQuiesce: true,
        clearAnchorMemo: true,
        syncJumpButton: !ownsViewport(),
      }
    },

    onScrollQuiesced() {
      scrollQuiescent = true
    },

    onTouchStart(touchCount) {
      activeTouches = Math.max(1, touchCount)
    },

    onTouchMove(touchCount) {
      if (touchCount > 0) activeTouches = touchCount
      clearDeferred()
      if (!touchInterrupted) {
        touchInterrupted = true
        autoscroll.userInterrupted()
      }
      return { stopBottomPin: true, stopLanding: true, stopAnchorHold: true }
    },

    onTouchEnd(touchCount) {
      activeTouches = Math.max(0, touchCount)
      if (activeTouches === 0) touchInterrupted = false
      return { armRest: !isContactActive() }
    },

    onPointerDown({ onScroller, offsetX, clientWidth, overflows, button, pointerType }) {
      if (
        button === 0 &&
        pointerType !== 'touch' &&
        isScrollbarPress({ onScroller, offsetX, clientWidth, overflows })
      ) {
        scrollbarDragActive = true
        interruptAutoscroll()
        return { interrupted: true, stopBottomPin: true, stopLanding: true, stopAnchorHold: true }
      }
      return { interrupted: false, stopBottomPin: false, stopLanding: false, stopAnchorHold: false }
    },

    onScrollbarDragEnd() {
      if (!scrollbarDragActive) return { armRest: false }
      scrollbarDragActive = false
      return { armRest: !isContactActive() }
    },

    onWheel({ timeStamp, deltaY }) {
      const continuesChain = timeStamp - lastWheelAt < WHEEL_CHAIN_GAP_MS
      lastWheelAt = timeStamp
      const sign = Math.sign(deltaY)
      const reverses = sign !== 0 && lastWheelSign !== 0 && sign !== lastWheelSign
      if (sign !== 0) lastWheelSign = sign
      wheelChainActive = true
      leaveEditor()
      if (deltaY < 0) interruptAutoscroll()
      return {
        armWheelChain: true,
        stopBottomPin: true,
        stopLanding: !continuesChain || reverses,
        stopAnchorHold: true,
      }
    },

    onWheelChainExpired() {
      wheelChainActive = false
    },

    onScrollKey({ upward }) {
      leaveEditor()
      if (upward) {
        interruptAutoscroll()
        return { stopBottomPin: true, stopLanding: true, stopAnchorHold: true }
      }
      return { stopBottomPin: false, stopLanding: true, stopAnchorHold: true }
    },

    onBranchChange() {
      clearDeferred()
      landingState = 'none'
      pendingBottom = false
      bottomPinActive = false
      pendingWrite = null
      lastDistanceTop = null
    },

    onHasNewerChange(hasNewer) {
      lastDistanceTop = null
      if (hasNewer) {
        pendingRepin = null
        smoothJumpCatchUp = false
      }
    },

    onJumpPending() {
      landingState = 'pending'
      clearDeferred()
    },

    onLandingStarted() {
      landingState = 'running'
      bottomPinActive = false
      clearDeferred()
      autoscroll.userInterrupted()
      return { rearmWheelChain: wheelChainActive }
    },

    onLandingStopped() {
      landingState = 'none'
      pendingBottom = false
    },

    onPendingBottomSet() {
      pendingBottom = true
      clearDeferred()
    },

    onPendingBottomCleared() {
      pendingBottom = false
    },

    onBottomPinStarted() {
      bottomPinActive = true
      pendingRepin = null
    },

    onBottomPinStopped() {
      bottomPinActive = false
    },

    onSmoothJumpToBottom({ now }) {
      pendingRepin = null
      leaveEditor()
      lastDistance = 0
      smoothJumpCatchUp = true
      if (streamActive) {
        autoscroll.streamStarted({ distanceFromBottomPx: 0 })
      } else {
        autoscroll.autoscrollApplied({ distanceFromBottomPx: 0 })
        pendingJumpAt = now
      }
    },

    onLandAtBottom({ now }) {
      pendingRepin = null
      leaveEditor()
      smoothJumpCatchUp = false
      lastDistance = 0
      pendingJumpAt = now
      if (streamActive) autoscroll.streamStarted({ distanceFromBottomPx: 0 })
      else autoscroll.autoscrollApplied({ distanceFromBottomPx: 0 })
    },

    onStreamUpdate({ streaming, hasNewer, reachedTail, leftTail, now, scrollTop }) {
      if (!streaming) {
        if (streamActive) {
          streamActive = false
          const wasSmoothJump = smoothJumpCatchUp
          const engaged = autoscroll.state === 'engaged' || wasSmoothJump
          smoothJumpCatchUp = false
          autoscroll.streamEnded()
          if (engaged && !leftTail && !hasNewer && !hasActiveJump()) {
            if (isMidGesture()) {
              pendingRepin = {
                scrollTopAtTrigger: scrollTop,
                unconditional: wasSmoothJump || undefined,
              }
              return 'none'
            }
            return 'startBottomPin'
          }
        }
        return 'none'
      }

      if (!streamActive) {
        streamActive = true
        const jumpedRecently = now - pendingJumpAt < JUMP_TO_BOTTOM_SETTLE_MS
        autoscroll.streamStarted({
          distanceFromBottomPx: hasActiveJump()
            ? Number.POSITIVE_INFINITY
            : jumpedRecently
              ? 0
              : reachedTail
                ? Number.POSITIVE_INFINITY
                : lastDistance,
        })
      }

      if (!hasNewer && !hasActiveJump() && autoscroll.state === 'engaged') {
        if (isMidGesture()) return 'none'
        return 'autoscrollWrite'
      }
      return ownsViewport() ? 'none' : 'syncJumpButton'
    },

    onViewportShrink({ hasFocusedEditor, hasNewer, distanceBeforePx, scrollTop }) {
      if (hasActiveJump()) return 'none'
      if (hasFocusedEditor) {
        if (editorLeft) return 'none'
        if (isMidGesture()) {
          pendingEditorReveal = true
          return 'none'
        }
        return 'editorReveal'
      }
      if (hasNewer || distanceBeforePx > NEAR_BOTTOM_THRESHOLD_PX) return 'none'
      if (isMidGesture()) {
        if (!pendingRepin?.unconditional) pendingRepin = { scrollTopAtTrigger: scrollTop }
        return 'none'
      }
      return 'startBottomPin'
    },

    onEditorEntered() {
      editorLeft = false
    },

    onViewportGrow({ hasFocusedEditor, scrollTop }) {
      if (!hasFocusedEditor || editorLeft || hasActiveJump()) return 'none'
      if (isMidGesture()) {
        pendingEditorReveal = true
        return 'none'
      }
      // At the bottom a growth clamps scrollTop; read as a gesture, that scroll would hold back
      // the reveals of the keyboard's shrink right behind it.
      pendingWrite = { scrollTop, owner: 'editorReveal' }
      return 'editorReveal'
    },

    onChapterBreakMounted({ hasNewer, preBreakDistancePx, scrollTop }) {
      if (hasNewer || hasActiveJump() || preBreakDistancePx > NEAR_BOTTOM_THRESHOLD_PX) {
        return 'none'
      }
      if (isMidGesture()) {
        if (!pendingRepin?.unconditional) pendingRepin = { scrollTopAtTrigger: scrollTop }
        return 'none'
      }
      return 'startBottomPin'
    },

    planRestFlush({ laidOut, scrollTop, distanceFromBottomPx, hasNewer, hasFocusedEditor }) {
      if (!laidOut || isMidGesture() || hasActiveJump() || bottomPinActive) {
        return { kind: 'skip' }
      }
      if (pendingEditorReveal) {
        pendingEditorReveal = false
        if (hasFocusedEditor) {
          pendingRepin = null
          return { kind: 'editorReveal' }
        }
      }
      if (pendingRepin != null) {
        const repin = pendingRepin
        pendingRepin = null
        if (
          !hasNewer &&
          !hasFocusedEditor &&
          (repin.unconditional === true ||
            Math.abs(scrollTop - repin.scrollTopAtTrigger) < 1 ||
            distanceFromBottomPx <= NEAR_BOTTOM_THRESHOLD_PX)
        ) {
          return { kind: 'startBottomPin' }
        }
      }
      let catchUpAutoscroll = false
      if (streamActive && !hasNewer && (autoscroll.state === 'engaged' || smoothJumpCatchUp)) {
        if (autoscroll.state !== 'engaged') autoscroll.streamStarted({ distanceFromBottomPx: 0 })
        catchUpAutoscroll = true
      }
      smoothJumpCatchUp = false
      return { kind: 'proceed', catchUpAutoscroll }
    },
  }
}
