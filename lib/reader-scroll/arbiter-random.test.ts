import { describe, expect, it } from 'vitest'

import { createScrollArbiter, REST_MS, type ScrollWriteOwner } from './arbiter'

const WALKS = 1_500
const TURNS = 4
const FRAME_MS = 16
const REST_FRAMES = Math.ceil(REST_MS / FRAME_MS)
const ENGAGE_PX = 80

function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The surface reduced to heights: a commit reads the reader before it changes them, a scroll event
 * comes a frame after its move, and growth or a loss of height moves scrollTop as a browser does.
 * `stand` is the plain answer, worked out from the heights and not from readings: how far off the
 * bottom the reader is, or was when they last moved if that is less, the turn's own rows left out.
 */
function openReader() {
  const a = createScrollArbiter()
  let rows = 5_000
  let card: number | null = null
  let client = 600
  /** The lines a narrower window has wrapped the rows into. */
  let wrapped = 0
  let observedClient = client
  let top = 0
  /** The rows the turn has added at the tail, its card aside. */
  let own = 0
  let ownAtMove = 0
  let atMove = 0
  let eventDue = false
  let stableFrames = 0
  let lastHeight = -1
  let quietFrames = 0
  let frames = 0

  const height = () => Math.max(client, rows + (card ?? 0))
  const distance = () => height() - client - top
  const moveTo = (next: number) => {
    const before = top
    top = Math.min(Math.max(0, next), height() - client)
    if (top === before) return false
    eventDue = true
    return true
  }
  const countAfresh = () => {
    atMove = distance()
    ownAtMove = own
  }
  const reading = () => ({
    scrollTop: top,
    distanceFromBottomPx: distance(),
    ownRows: own > 0 || card != null,
  })
  const layout = () => {
    if (moveTo(top)) countAfresh()
  }
  const write = (next: number, owner: ScrollWriteOwner) => {
    if (!moveTo(next)) return
    a.recordProgrammaticWrite(top, owner)
    if (owner !== 'anchor') countAfresh()
  }

  const assertBottom = () => {
    if (!a.bottomPinActive) return
    write(height(), 'bottomPin')
    stableFrames = height() === lastHeight ? stableFrames + 1 : 0
    lastHeight = height()
    if (stableFrames >= 10) a.onBottomPinStopped()
  }
  const startPin = () => {
    a.onBottomPinStarted()
    stableFrames = 0
    lastHeight = -1
    assertBottom()
  }
  const follow = () => {
    write(height(), 'autoscroll')
    a.autoscrollApplied(0)
  }

  const addOwn = (px: number) => {
    rows += px
    own += px
  }

  const commit = (change: () => void = () => {}) => {
    layout()
    a.onBeforeCommit(reading())
    change()
    layout()
  }
  const streamCommit = (change: () => void) => {
    commit(change)
    const action = a.onStreamUpdate({
      streaming: card != null,
      hasNewer: false,
      reachedTail: false,
      leftTail: false,
      now: 1e9 + frames * FRAME_MS,
      scrollTop: top,
    })
    if (action === 'startBottomPin') startPin()
    if (action === 'autoscrollWrite') follow()
  }

  const frame = () => {
    frames += 1
    quietFrames += 1
    layout()
    if (eventDue) {
      eventDue = false
      const { armScrollQuiesce } = a.onScroll(reading())
      if (armScrollQuiesce) quietFrames = 0
    }
    if (quietFrames === REST_FRAMES) {
      a.onScrollQuiesced()
      const plan = a.planRestFlush({
        laidOut: true,
        scrollTop: top,
        distanceFromBottomPx: distance(),
        hasNewer: false,
        hasFocusedEditor: false,
      })
      if (plan.kind === 'startBottomPin') startPin()
      if (plan.kind === 'proceed' && plan.catchUpAutoscroll) follow()
    }
    assertBottom()
    layout()
    const before = observedClient
    observedClient = client
    if (client >= before) return
    const action = a.onViewportShrink({
      hasFocusedEditor: false,
      hasNewer: false,
      distanceBeforePx: height() - top - before,
      scrollTop: top,
    })
    if (action === 'startBottomPin') startPin()
  }

  return {
    a,
    distance,
    frame,
    /** As of now: a loss of height not laid out yet moves the reader first. */
    get stand() {
      layout()
      return Math.min(atMove, distance() - (own - ownAtMove))
    },
    /** How far off they were when they last moved, or as the last reply ended below them. */
    get lastMove() {
      layout()
      return atMove
    },
    get top() {
      return top
    },
    resize: (deltaPx: number) => {
      client += deltaPx
    },
    wheel: (deltaPx: number) => {
      a.onWheel({ timeStamp: frames * FRAME_MS, deltaY: deltaPx })
      a.onBottomPinStopped()
      layout()
      if (moveTo(top + deltaPx)) countAfresh()
    },
    /**
     * A narrower window, or a wider one: the rows wrap into so many lines more than at first. Never
     * in the frame of an undo or a resize.
     */
    wrapInto: (px: number) => {
      frame()
      rows += px - wrapped
      wrapped = px
    },
    /** Something above the tail opens: a reply's reasoning. */
    open: (px: number) => commit(() => (rows += px)),
    appendOwnRow: (px: number) => commit(() => addOwn(px)),
    /** Rows loaded above in the same commit: the anchor rule holds the reader's row in place. */
    appendOwnRowAndPrepend: (px: number, abovePx: number) =>
      commit(() => {
        addOwn(px)
        rows += abovePx
        write(top + abovePx, 'anchor')
      }),
    removeTail: (px: number) => commit(() => (rows -= px)),
    extendToTail: (px: number) => {
      commit(() => (rows += px))
      a.onHasNewerChange(false)
      countAfresh()
      commit()
    },
    stream: (px: number) => streamCommit(() => (card = (card ?? 0) + px)),
    endStream: () => {
      // The committed reply is taller than its card: its footer comes with it.
      streamCommit(() => {
        atMove = distance()
        ownAtMove = 0
        rows += (card ?? 0) + 28
        card = null
        own = 0
      })
      // The run's end opens the turn controls again.
      commit()
    },
    settle: () => {
      for (let i = 0; i < 2 * REST_FRAMES + 12; i += 1) frame()
    },
  }
}

describe('a stream starts by where the reader stood', () => {
  it(`agrees with a plain model over ${WALKS} random walks`, () => {
    const seen = { engaged: 0, disengaged: 0, followed: 0, held: 0 }
    for (let seed = 1; seed <= WALKS; seed += 1) {
      const chance = random(seed)
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(chance() * xs.length)]
      const r = openReader()
      const idle = (max: number) => {
        for (let n = Math.floor(chance() * (max + 1)); n > 0; n -= 1) r.frame()
      }
      r.wheel(10_000)
      r.settle()

      for (let turn = 1; turn <= TURNS; turn += 1) {
        const where = `walk ${seed}, turn ${turn}`
        if (chance() < 0.4) r.wheel(pick([-30, -70, -90, -400, 60, 2_000]))
        r.frame()
        idle(14)
        if (chance() < 0.15) r.extendToTail(3_000)
        if (chance() < 0.15) r.removeTail(pick([120, 900]))
        idle(2)
        if (chance() < 0.15) r.open(pick([60, 300]))
        // Opened and closed again, the rail wraps the rows there and back.
        for (let n = Math.floor(chance() * 3); n > 0; n -= 1) {
          r.wrapInto(pick([0, 40, 6_000]))
          idle(2)
          if (chance() < 0.5) r.open(0)
        }
        idle(2)
        // The strip closes as a reply lands and opens again with its chips, a commit between.
        if (chance() < 0.3) {
          r.resize(258)
          idle(3)
          r.open(0)
          r.resize(-258)
          idle(3)
        }

        // The strip and the composer change height around a Send.
        r.resize(pick([0, 0, 20, 100]))
        idle(2)
        r.resize(pick([0, -8, 62, -62]))
        idle(3)
        const ownRow = pick([142, 170, 900])
        if (chance() < 0.2) r.appendOwnRowAndPrepend(ownRow, 700)
        else r.appendOwnRow(ownRow)
        idle(3)
        if (chance() < 0.15) r.wheel(pick([-40, -300, 500]))
        idle(1)

        const expected = r.stand <= ENGAGE_PX ? 'engaged' : 'disengaged'
        const lastMove = r.lastMove
        r.stream(pick([80, 82, 110]))
        // Whatever came between since: who was at the bottom then is never left behind.
        expect(r.a.lastDistance, `${where}: no more than at the last move`).toBeLessThanOrEqual(
          lastMove,
        )
        expect(r.a.autoscrollState, `${where}: the stream's start`).toBe(expected)
        seen[expected] += 1

        const stoodAt = r.top
        const nudge = chance() < 0.25 ? Math.floor(chance() * 20) : -1
        for (let n = 0; n < 20; n += 1) {
          if (n === nudge) r.wheel(-50)
          r.stream(Math.floor(chance() * 90))
          idle(3)
        }
        r.endStream()
        r.settle()
        if (nudge >= 0) continue
        if (expected === 'engaged') {
          expect(r.distance(), `${where}: followed to the end`).toBeLessThanOrEqual(1)
          seen.followed += 1
        } else {
          expect(r.top, `${where}: left where they stood`).toBe(stoodAt)
          seen.held += 1
        }
      }
    }
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(300)
  })
})
