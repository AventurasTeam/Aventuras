// lib/reader-scroll/arbiter.test.ts
import { describe, expect, it } from 'vitest'

import { createScrollArbiter, NEAR_BOTTOM_THRESHOLD_PX } from './arbiter'

const restContext = (
  overrides: Partial<Parameters<ReturnType<typeof createScrollArbiter>['planRestFlush']>[0]> = {},
) => ({
  laidOut: true,
  scrollTop: 1_000,
  distanceFromBottomPx: 0,
  hasNewer: false,
  hasFocusedEditor: false,
  ...overrides,
})

type Reading = Parameters<ReturnType<typeof createScrollArbiter>['onBeforeCommit']>[0]

const at = (
  scrollTop: number,
  distanceFromBottomPx: number,
  over: Partial<Reading> = {},
): Reading => ({
  scrollTop,
  distanceFromBottomPx,
  wrap: 'wide',
  height: 600,
  ownRows: false,
  ...over,
})

/** With the turn's own row or its streaming card at the tail. */
const inTurn = (scrollTop: number, distanceFromBottomPx: number, over: Partial<Reading> = {}) =>
  at(scrollTop, distanceFromBottomPx, { ownRows: true, ...over })

describe('createScrollArbiter', () => {
  describe('two-level contact and gesture authority', () => {
    it('tracks multi-touch by active touch count and keeps touchInterrupted until the last finger lifts', () => {
      const a = createScrollArbiter()
      a.onStreamUpdate({
        streaming: true,
        hasNewer: false,
        reachedTail: false,
        leftTail: false,
        now: 100,
        scrollTop: 500,
      })
      expect(a.autoscrollState).toBe('engaged')

      a.onTouchStart(1)
      expect(a.contactActive).toBe(true)
      expect(a.midGesture).toBe(true)
      // Plain touchstart does not disengage autoscroll.
      expect(a.autoscrollState).toBe('engaged')

      a.onTouchMove(1)
      expect(a.autoscrollState).toBe('disengaged')

      // Second finger lands, first finger lifts: still in contact, rest does not arm.
      a.onTouchStart(2)
      expect(a.onTouchEnd(1)).toEqual({ armRest: false })
      expect(a.contactActive).toBe(true)
      expect(a.midGesture).toBe(true)

      // Final finger lifts: contact clears and rest arms.
      expect(a.onTouchEnd(0)).toEqual({ armRest: true })
      expect(a.contactActive).toBe(false)
      expect(a.midGesture).toBe(false)
    })

    it('arms scrollbar drag only for primary non-touch presses on an overflowing scrollbar', () => {
      const a = createScrollArbiter()
      const base = { onScroller: true, offsetX: 805, clientWidth: 800, overflows: true }

      // Right-click and touch-synthesized pointerdown never arm scrollbarDragActive.
      expect(a.onPointerDown({ ...base, button: 2, pointerType: 'mouse' }).interrupted).toBe(false)
      expect(a.contactActive).toBe(false)
      expect(a.onPointerDown({ ...base, button: 0, pointerType: 'touch' }).interrupted).toBe(false)
      expect(a.contactActive).toBe(false)
      expect(
        a.onPointerDown({ ...base, overflows: false, button: 0, pointerType: 'mouse' }).interrupted,
      ).toBe(false)
      expect(a.contactActive).toBe(false)

      // Primary mouse press on scrollbar arms drag and interrupts.
      expect(a.onPointerDown({ ...base, button: 0, pointerType: 'mouse' })).toEqual({
        interrupted: true,
        stopBottomPin: true,
        stopLanding: true,
        stopAnchorHold: true,
      })
      expect(a.contactActive).toBe(true)
      expect(a.midGesture).toBe(true)

      expect(a.onScrollbarDragEnd()).toEqual({ armRest: true })
      expect(a.contactActive).toBe(false)
      // Redundant release events are no-ops.
      expect(a.onScrollbarDragEnd()).toEqual({ armRest: false })
    })

    it('distinguishes scroll momentum (!scrollQuiescent) from active contact', () => {
      const a = createScrollArbiter()
      const outcome = a.onScroll(at(400, 200))
      expect(outcome).toEqual({
        isEcho: false,
        echoOwner: null,
        armScrollQuiesce: true,
        clearAnchorMemo: true,
        syncJumpButton: true,
      })
      expect(a.contactActive).toBe(false)
      expect(a.midGesture).toBe(true)
      expect(a.planRestFlush(restContext({ scrollTop: 400, distanceFromBottomPx: 200 }))).toEqual({
        kind: 'skip',
      })

      a.onScrollQuiesced()
      expect(a.midGesture).toBe(false)
      expect(a.planRestFlush(restContext({ scrollTop: 400, distanceFromBottomPx: 200 }))).toEqual({
        kind: 'proceed',
        catchUpAutoscroll: false,
      })
    })
  })

  describe('programmatic-write echo suppression', () => {
    it.each(['autoscroll', 'bottomPin', 'landing', 'editorReveal'] as const)(
      'suppresses %s echo within 1 px without tripping scrollQuiescent',
      (owner) => {
        const a = createScrollArbiter()
        a.recordProgrammaticWrite(850.4, owner)
        const echo = a.onScroll(at(850, 0))
        expect(echo).toEqual({
          isEcho: true,
          echoOwner: owner,
          armScrollQuiesce: false,
          clearAnchorMemo: true,
          syncJumpButton: true,
        })
        expect(a.scrollQuiescent).toBe(true)
        expect(a.midGesture).toBe(false)

        // One-shot: a later scroll at the same scrollTop is treated as user movement.
        const next = a.onScroll(at(850, 0))
        expect(next.isEcho).toBe(false)
        expect(a.scrollQuiescent).toBe(false)
      },
    )

    it('preserves lastDistance, anchorMemo, and autoscroll on anchor-write echo', () => {
      const a = createScrollArbiter()
      a.onScroll(at(900, 10))
      a.onScrollQuiesced()
      a.recordProgrammaticWrite(1_200, 'anchor')
      const echo = a.onScroll(at(1_200, 300))
      expect(echo).toEqual({
        isEcho: true,
        echoOwner: 'anchor',
        armScrollQuiesce: false,
        clearAnchorMemo: false,
        syncJumpButton: true,
      })
      expect(a.lastDistance).toBe(10)
      expect(a.scrollQuiescent).toBe(true)
    })

    it('pauses jump-button sync while a landing or bottom pin owns the viewport', () => {
      const a = createScrollArbiter()
      a.onBottomPinStarted()
      a.recordProgrammaticWrite(1_000, 'bottomPin')
      expect(a.onScroll(at(1_000, 0)).syncJumpButton).toBe(false)
      a.onBottomPinStopped()

      a.onLandingStarted()
      a.recordProgrammaticWrite(400, 'landing')
      expect(a.onScroll(at(400, 600)).syncJumpButton).toBe(false)
    })
  })

  describe('write-priority hierarchy and deferred writes', () => {
    it('blocks viewport shrink and chapter break while a jump is pending or running', () => {
      const a = createScrollArbiter()
      a.onJumpPending()
      expect(
        a.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      expect(
        a.onViewportShrink({
          hasFocusedEditor: true,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      expect(
        a.onChapterBreakMounted({ hasNewer: false, preBreakDistancePx: 0, scrollTop: 1_000 }),
      ).toBe('none')

      a.onLandingStarted()
      expect(
        a.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('none')

      a.onLandingStopped()
      expect(
        a.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('startBottomPin')
    })

    it('starts a stream disengaged when it begins during a pending or running jump', () => {
      const a = createScrollArbiter()
      a.onLandingStarted()
      expect(
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 100,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      expect(a.autoscrollState).toBe('disengaged')

      // Even after the landing finishes, subsequent chunks must not yank to bottom.
      a.onLandingStopped()
      expect(
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 200,
          scrollTop: 200,
        }),
      ).toBe('syncJumpButton')
    })

    it('pauses engaged autoscroll mid-gesture and catches up at rest', () => {
      const a = createScrollArbiter()
      expect(
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 0,
          scrollTop: 1_000,
        }),
      ).toBe('autoscrollWrite')

      a.onTouchStart(1)
      expect(
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 50,
          scrollTop: 1_000,
        }),
      ).toBe('none')

      a.onTouchEnd(0)
      expect(a.planRestFlush(restContext())).toEqual({
        kind: 'proceed',
        catchUpAutoscroll: true,
      })
    })

    it('keeps smooth jumpToBottom caught up across fast streaming unless interrupted', () => {
      const a = createScrollArbiter()
      // Stream starts away from bottom -> disengaged.
      a.onScroll(at(100, 900))
      a.onScrollQuiesced()
      a.onStreamUpdate({
        streaming: true,
        hasNewer: false,
        reachedTail: false,
        leftTail: false,
        now: 100,
        scrollTop: 100,
      })
      expect(a.autoscrollState).toBe('disengaged')

      // In-tail smooth jumpToBottom latches catch-up.
      a.onSmoothJumpToBottom({ now: 200 })
      expect(a.autoscrollState).toBe('engaged')
      // Smooth-scroll intermediate events with distance > 80 px do not disengage it.
      a.onScroll(at(600, 500))
      expect(a.autoscrollState).toBe('engaged')
      expect(a.midGesture).toBe(true)
      // Chunk during animation waits for rest.
      expect(
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 250,
          scrollTop: 600,
        }),
      ).toBe('none')

      // At rest, catches up to live bottom.
      a.onScrollQuiesced()
      expect(a.planRestFlush(restContext({ scrollTop: 900, distanceFromBottomPx: 250 }))).toEqual({
        kind: 'proceed',
        catchUpAutoscroll: true,
      })
    })

    it('cancels smooth jumpToBottom catch-up on user interruption', () => {
      const a = createScrollArbiter()
      a.onStreamUpdate({
        streaming: true,
        hasNewer: false,
        reachedTail: false,
        leftTail: false,
        now: 100,
        scrollTop: 1_000,
      })
      a.onSmoothJumpToBottom({ now: 200 })
      a.onScroll(at(600, 400))
      a.onWheel({ timeStamp: 220, deltaY: -20 })
      a.onScrollQuiesced()
      expect(a.autoscrollState).toBe('disengaged')
      expect(a.planRestFlush(restContext({ scrollTop: 550, distanceFromBottomPx: 450 }))).toEqual({
        kind: 'proceed',
        catchUpAutoscroll: false,
      })
    })

    it('pins unconditionally at rest if a stream ends mid-uninterrupted smooth jumpToBottom', () => {
      const a = createScrollArbiter()
      a.onStreamUpdate({
        streaming: true,
        hasNewer: false,
        reachedTail: false,
        leftTail: false,
        now: 100,
        scrollTop: 1_000,
      })
      a.onSmoothJumpToBottom({ now: 200 })
      a.onScroll(at(600, 400))
      expect(
        a.onStreamUpdate({
          streaming: false,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 250,
          scrollTop: 600,
        }),
      ).toBe('none')
      a.onScrollQuiesced()
      expect(a.planRestFlush(restContext({ scrollTop: 960, distanceFromBottomPx: 45 }))).toEqual({
        kind: 'startBottomPin',
      })
    })

    it('preserves an unconditional smooth-jump re-pin across later mid-gesture shrink or break', () => {
      for (const trigger of [
        (a: ReturnType<typeof createScrollArbiter>) =>
          a.onViewportShrink({
            hasFocusedEditor: false,
            hasNewer: false,
            distanceBeforePx: 10,
            scrollTop: 600,
          }),
        (a: ReturnType<typeof createScrollArbiter>) =>
          a.onChapterBreakMounted({
            hasNewer: false,
            preBreakDistancePx: 10,
            scrollTop: 600,
          }),
      ]) {
        const a = createScrollArbiter()
        a.onStreamUpdate({
          streaming: true,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 100,
          scrollTop: 1_000,
        })
        a.onSmoothJumpToBottom({ now: 200 })
        a.onScroll(at(600, 400))
        a.onStreamUpdate({
          streaming: false,
          hasNewer: false,
          reachedTail: false,
          leftTail: false,
          now: 250,
          scrollTop: 600,
        })
        expect(trigger(a)).toBe('none')
        a.onScrollQuiesced()
        // Smooth scroll moved past trigger and stopped > 20 px from new bottom: still pins.
        expect(a.planRestFlush(restContext({ scrollTop: 960, distanceFromBottomPx: 45 }))).toEqual({
          kind: 'startBottomPin',
        })
      }
    })

    it('evaluates deferred bottom re-pins by stationary hold or near-bottom finish', () => {
      // Stationary thumb release -> re-pins at rest.
      const stationary = createScrollArbiter()
      stationary.onTouchStart(1)
      expect(
        stationary.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 10,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      stationary.onTouchEnd(0)
      expect(
        stationary.planRestFlush(restContext({ scrollTop: 1_000, distanceFromBottomPx: 59 })),
      ).toEqual({ kind: 'startBottomPin' })

      // Upward fling moving 40 px away -> drops without pinning.
      const flungAway = createScrollArbiter()
      flungAway.onScroll(at(990, 10))
      expect(
        flungAway.onChapterBreakMounted({
          hasNewer: false,
          preBreakDistancePx: 10,
          scrollTop: 990,
        }),
      ).toBe('none')
      flungAway.onScroll(at(920, 80))
      flungAway.onScrollQuiesced()
      expect(
        flungAway.planRestFlush(restContext({ scrollTop: 920, distanceFromBottomPx: 80 })),
      ).toEqual({ kind: 'proceed', catchUpAutoscroll: false })

      // Scroll landing inside the 20 px band -> re-pins.
      const landedNear = createScrollArbiter()
      landedNear.onScroll(at(985, 15))
      landedNear.onChapterBreakMounted({
        hasNewer: false,
        preBreakDistancePx: 15,
        scrollTop: 985,
      })
      landedNear.onScroll(at(1_010, NEAR_BOTTOM_THRESHOLD_PX))
      landedNear.onScrollQuiesced()
      expect(
        landedNear.planRestFlush(
          restContext({ scrollTop: 1_010, distanceFromBottomPx: NEAR_BOTTOM_THRESHOLD_PX }),
        ),
      ).toEqual({ kind: 'startBottomPin' })
    })

    it('clears deferred re-pin on user interrupt, hasNewer flip, or branch change', () => {
      for (const clear of [
        (a: ReturnType<typeof createScrollArbiter>) => a.onScrollKey({ upward: true }),
        (a: ReturnType<typeof createScrollArbiter>) => a.onHasNewerChange(true),
        (a: ReturnType<typeof createScrollArbiter>) => a.onBranchChange(),
      ]) {
        const a = createScrollArbiter()
        a.onTouchStart(1)
        a.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        })
        clear(a)
        a.onTouchEnd(0)
        expect(
          a.planRestFlush(restContext({ scrollTop: 1_000, distanceFromBottomPx: 49 })),
        ).toEqual({ kind: 'proceed', catchUpAutoscroll: false })
      }
    })

    it('defers focused in-row editor reveal mid-gesture and runs it ahead of bottom re-pin', () => {
      const a = createScrollArbiter()
      a.onTouchStart(1)
      expect(
        a.onViewportShrink({
          hasFocusedEditor: false,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      expect(
        a.onViewportShrink({
          hasFocusedEditor: true,
          hasNewer: false,
          distanceBeforePx: 0,
          scrollTop: 1_000,
        }),
      ).toBe('none')
      a.onTouchEnd(0)
      expect(a.planRestFlush(restContext({ hasFocusedEditor: true }))).toEqual({
        kind: 'editorReveal',
      })
      // The cleared bottom re-pin must not fire once editor focus later leaves.
      expect(a.planRestFlush(restContext({ hasFocusedEditor: false }))).toEqual({
        kind: 'proceed',
        catchUpAutoscroll: false,
      })
    })
  })

  describe('a viewport changing under an inline editor', () => {
    const grow = (a: ReturnType<typeof createScrollArbiter>, hasFocusedEditor = true) =>
      a.onViewportGrow({ hasFocusedEditor, scrollTop: 1_000 })
    const shrink = (a: ReturnType<typeof createScrollArbiter>) =>
      a.onViewportShrink({
        hasFocusedEditor: true,
        hasNewer: false,
        distanceBeforePx: 0,
        scrollTop: 1_000,
      })

    it('reveals the focused editor, and nothing without one', () => {
      const a = createScrollArbiter()
      a.onEditorEntered()
      expect(grow(a)).toBe('editorReveal')
      expect(grow(a, false)).toBe('none')
    })

    const userMoves: [string, (a: ReturnType<typeof createScrollArbiter>) => void][] = [
      [
        'a drag',
        (a) => {
          a.onTouchStart(1)
          a.onTouchMove(1)
          a.onTouchEnd(0)
        },
      ],
      ['a wheel up', (a) => a.onWheel({ timeStamp: 0, deltaY: -40 })],
      ['a wheel down', (a) => a.onWheel({ timeStamp: 0, deltaY: 40 })],
      ['a scroll key up', (a) => a.onScrollKey({ upward: true })],
      ['a scroll key down', (a) => a.onScrollKey({ upward: false })],
      [
        'a scrollbar press',
        (a) => {
          a.onPointerDown({
            onScroller: true,
            offsetX: 805,
            clientWidth: 800,
            overflows: true,
            button: 0,
            pointerType: 'mouse',
          })
          a.onScrollbarDragEnd()
        },
      ],
      ['a jump to the bottom', (a) => a.onSmoothJumpToBottom({ now: 0 })],
      ['a slice swap to the bottom', (a) => a.onLandAtBottom({ now: 0 })],
      [
        'a jump to an entry',
        (a) => {
          a.onJumpPending()
          a.onLandingStarted()
          a.onLandingStopped()
        },
      ],
    ]

    it.each(userMoves)('leaves the reader where %s took it', (_, move) => {
      const a = createScrollArbiter()
      a.onEditorEntered()
      move(a)
      expect(shrink(a)).toBe('none')
      expect(grow(a)).toBe('none')
    })

    it('reveals again once the user is back in the editor', () => {
      const a = createScrollArbiter()
      a.onWheel({ timeStamp: 0, deltaY: 40 })
      a.onEditorEntered()
      expect(shrink(a)).toBe('editorReveal')
      expect(grow(a)).toBe('editorReveal')
    })

    it.each([
      [
        'a wheel',
        (a: ReturnType<typeof createScrollArbiter>) => a.onWheel({ timeStamp: 0, deltaY: 40 }),
      ],
      ['a key', (a: ReturnType<typeof createScrollArbiter>) => a.onScrollKey({ upward: false })],
    ])('drops a reveal waiting for rest once %s scrolls on down', (_, move) => {
      const a = createScrollArbiter()
      a.onEditorEntered()
      a.onTouchStart(1)
      expect(shrink(a)).toBe('none')
      a.onTouchEnd(0)
      move(a)
      expect(a.planRestFlush(restContext({ hasFocusedEditor: true })).kind).toBe('proceed')
    })

    it('waits for rest mid-gesture, and for a jump not at all', () => {
      const a = createScrollArbiter()
      a.onEditorEntered()
      a.onTouchStart(1)
      expect(grow(a)).toBe('none')
      a.onTouchEnd(0)
      expect(a.planRestFlush(restContext({ hasFocusedEditor: true }))).toEqual({
        kind: 'editorReveal',
      })

      a.onPendingBottomSet()
      a.onEditorEntered()
      expect(grow(a)).toBe('none')
      a.onPendingBottomCleared()
      expect(a.planRestFlush(restContext({ hasFocusedEditor: true })).kind).toBe('proceed')
    })

    // Growing at the bottom clamps scrollTop, and the keyboard's shrink follows at once.
    it("takes the growth's own clamp for no gesture, so the next shrink reveals at once", () => {
      const a = createScrollArbiter()
      a.onEditorEntered()
      grow(a)
      expect(a.onScroll(at(1_000, 0)).isEcho).toBe(true)
      expect(shrink(a)).toBe('editorReveal')
    })
  })

  describe('where the reader stands as a stream starts', () => {
    const stream = (a: ReturnType<typeof createScrollArbiter>, streaming = true) =>
      a.onStreamUpdate({
        streaming,
        hasNewer: false,
        reachedTail: false,
        leftTail: false,
        now: 10_000,
        scrollTop: 0,
      })

    it("leaves the turn's own row out when a write's event comes after it", () => {
      const a = createScrollArbiter()
      a.recordProgrammaticWrite(1_008, 'bottomPin')
      a.onBeforeCommit(at(1_008, 0))
      a.onScroll(inTurn(1_008, 142))
      expect(stream(a)).toBe('autoscrollWrite')
    })

    it("keeps following when a clamp's event comes after the streaming card", () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 0))
      // The composer gave its lines back, and the browser took 62 px off scrollTop.
      a.onBeforeCommit(at(938, 0))
      a.onBeforeCommit(inTurn(938, 142))
      stream(a)
      a.onScroll(inTurn(938, 222))
      expect(a.autoscrollState).toBe('engaged')
    })

    it('keeps a bottom reader at the bottom through an anchor write', () => {
      const a = createScrollArbiter()
      a.onBeforeCommit(at(1_000, 0))
      a.recordProgrammaticWrite(1_700, 'anchor')
      a.onBeforeCommit(inTurn(1_700, 142))
      expect(stream(a)).toBe('autoscrollWrite')
    })

    it('counts a reply that grew below a reader who stopped following it', () => {
      const a = createScrollArbiter()
      a.onBeforeCommit(at(1_000, 0))
      stream(a)
      a.onWheel({ timeStamp: 0, deltaY: -40 })
      a.onScroll(inTurn(950, 50))
      a.onBeforeCommit(inTurn(950, 1_050))
      stream(a, false)
      a.onBeforeCommit(at(950, 1_050))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('counts the rows a slice brought when it reached the tail', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 40))
      a.onHasNewerChange(false)
      a.onBeforeCommit(at(1_000, 3_040))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it("doesn't carry a reading into another branch", () => {
      const a = createScrollArbiter()
      a.onScroll(at(300, 0))
      a.onBranchChange()
      a.onBeforeCommit(at(300, 2_000))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('counts a bottom that came nearer', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 930))
      // A regenerated reply left.
      a.onBeforeCommit(at(1_000, 30))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })

    // The suggestion strip lets go of its chips as a reply lands, and opens again with the next.
    it('forgets a bottom that came near and went away again', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 330))
      a.onBeforeCommit(at(1_000, 72, { height: 858 }))
      a.onBeforeCommit(at(1_000, 326, { height: 604 }))
      a.onBeforeCommit(inTurn(1_000, 468))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    // Under 80 px is the bottom; the keyboard opens, and closes only after the turn's row is there.
    it('leaves out the height a keyboard took from a reader near the bottom', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 30))
      a.onBeforeCommit(at(1_000, 330, { height: 300 }))
      a.onBeforeCommit(inTurn(1_000, 472, { height: 300 }))
      a.onBeforeCommit(inTurn(1_000, 172))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })

    it('counts the height a closing keyboard gives to a reader above', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 350, { height: 300 }))
      a.onBeforeCommit(at(1_000, 50))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })

    it('counts what opened below a reader at the bottom', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 0))
      a.onBeforeCommit(at(1_000, 300))
      a.onBeforeCommit(inTurn(1_000, 442))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('leaves out what a narrower window re-wrapped below a reader at the bottom', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 0))
      a.onBeforeCommit(at(1_000, 6_244, { wrap: 'narrow' }))
      a.onBeforeCommit(at(1_000, 6_244, { wrap: 'narrow' }))
      a.onBeforeCommit(at(1_000, 6_386, { wrap: 'narrow', ownRows: true }))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })

    it('counts from the bottom again once the reader moves in the narrower window', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 0))
      a.onBeforeCommit(at(1_000, 6_244, { wrap: 'narrow' }))
      a.onScroll(at(1_100, 6_144, { wrap: 'narrow' }))
      a.onBeforeCommit(at(1_100, 6_144, { wrap: 'narrow' }))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('takes back what a narrower window wrapped once it is wide again', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 400))
      a.onBeforeCommit(at(1_000, 1_800, { wrap: 'narrow' }))
      a.onBeforeCommit(at(1_000, 400))
      a.onBeforeCommit(inTurn(1_000, 542))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('tells rows that a commit brought from the lines a new wrap brings', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 5_000))
      a.onBeforeCommit(at(1_000, 5_000))
      // 9,000 px above, the anchor rule holding the reader's row.
      a.recordProgrammaticWrite(10_000, 'anchor')
      a.onContentMeasured(15_600, 'wide')
      a.onBeforeCommit(at(10_000, 5_800, { wrap: 'narrow' }))
      stream(a)
      expect(a.autoscrollState).toBe('disengaged')
    })

    it('leaves out the strip that opens as a reply ends', () => {
      const a = createScrollArbiter()
      stream(a)
      a.onScroll(inTurn(1_000, 50, { height: 858 }))
      stream(a, false)
      a.onBeforeCommit(at(1_000, 308))
      a.onBeforeCommit(inTurn(1_000, 450))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })

    it('counts a bottom that a wider window brought near', () => {
      const a = createScrollArbiter()
      a.onScroll(at(1_000, 900))
      a.onBeforeCommit(at(1_000, 60, { wrap: 'wider' }))
      stream(a)
      expect(a.autoscrollState).toBe('engaged')
    })
  })

  describe('wheel-chain liveness and post-commit grace', () => {
    it('stays live across slow commits and requests a grace re-arm on landing start', () => {
      const a = createScrollArbiter()
      expect(a.onWheel({ timeStamp: 100, deltaY: -20 })).toEqual({
        armWheelChain: true,
        stopBottomPin: true,
        stopLanding: true,
        stopAnchorHold: true,
      })
      expect(a.wheelChainActive).toBe(true)

      // Second event in chain keeps landing alive.
      expect(a.onWheel({ timeStamp: 116, deltaY: -20 }).stopLanding).toBe(false)

      // Landing starts while timer hasn't fired (even if a synchronous commit exceeded 100 ms).
      expect(a.onLandingStarted()).toEqual({ rearmWheelChain: true })
      expect(a.wheelChainActive).toBe(true)

      // Reversal drops the landing.
      expect(a.onWheel({ timeStamp: 132, deltaY: 20 }).stopLanding).toBe(true)

      // Quiescence timer clears wheelChainActive.
      a.onWheelChainExpired()
      expect(a.wheelChainActive).toBe(false)
      expect(a.onLandingStarted()).toEqual({ rearmWheelChain: false })
    })
  })
})
