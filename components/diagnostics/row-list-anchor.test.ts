import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { anchoredScrollTop, createScrollOwner } from './row-list-anchor'

describe('anchoredScrollTop', () => {
  it('moves the offset down by what was inserted above the anchor row', () => {
    expect(
      anchoredScrollTop({ scrollTop: 1600, anchorStartBefore: 1640, anchorStartAfter: 1684 }),
    ).toBe(1644)
  })

  it('moves the offset up by what shrank above the anchor row', () => {
    expect(
      anchoredScrollTop({ scrollTop: 1600, anchorStartBefore: 1640, anchorStartAfter: 1480 }),
    ).toBe(1440)
  })

  it('keeps the offset when the anchor row did not move', () => {
    expect(
      anchoredScrollTop({ scrollTop: 1600, anchorStartBefore: 1640, anchorStartAfter: 1640 }),
    ).toBe(1600)
  })

  it('never goes above the top of the list', () => {
    expect(anchoredScrollTop({ scrollTop: 20, anchorStartBefore: 60, anchorStartAfter: 0 })).toBe(0)
  })
})

// What the plays can't time: the rest window, a scroll event between a measurement and its render,
// and a row whose first height is exactly its estimate.
describe('createScrollOwner', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  const KEYS = ['a', 'b', 'c']

  function listOf(starts: number[]) {
    const scroller = { scrollTop: 0, scrollHeight: 10_000, clientHeight: 400 }
    const owner = createScrollOwner({
      scroller: () => scroller as HTMLElement,
      indexOf: (key) => KEYS.indexOf(key),
      startOf: (index) => starts[index],
      rowAt: (offset) => {
        const index = starts.findLastIndex((start) => start <= offset)
        return { key: KEYS[index]!, start: starts[index]! }
      },
    })
    const scrollTo = (offset: number) => {
      scroller.scrollTop = offset
      owner.onScroll()
    }
    return { scroller, starts, owner, scrollTo }
  }

  /** Scrolled down long ago, with a row of 30 added above during what `gesture` starts. */
  function owedDuring(gesture: (list: ReturnType<typeof listOf>) => void) {
    const list = listOf([0, 100, 200])
    list.scrollTo(150)
    list.owner.onRender(KEYS, true)
    vi.advanceTimersByTime(1000)
    gesture(list)
    list.starts[1] = 130
    list.starts[2] = 230
    list.owner.onRender(KEYS, true)
    return list
  }

  function liftableTouch() {
    const target = new EventTarget()
    const lift = () =>
      target.dispatchEvent(Object.assign(new Event('touchend'), { targetTouches: [] }))
    return { target, lift }
  }

  it('writes nothing until 150 ms after a scroll event', () => {
    const { scroller } = owedDuring(({ scrollTo }) => scrollTo(150))

    vi.advanceTimersByTime(140)
    expect(scroller.scrollTop).toBe(150)
    vi.advanceTimersByTime(200)
    expect(scroller.scrollTop).toBe(180)
  })

  it('writes nothing until 150 ms after scroll input', () => {
    const { scroller } = owedDuring(({ owner }) => owner.markInput())

    vi.advanceTimersByTime(140)
    expect(scroller.scrollTop).toBe(150)
    vi.advanceTimersByTime(200)
    expect(scroller.scrollTop).toBe(180)
  })

  it('writes nothing until 150 ms after the finger lifts', () => {
    const { target, lift } = liftableTouch()
    const { scroller } = owedDuring(({ owner }) => owner.holdTouch(target))

    vi.advanceTimersByTime(1000)
    lift()
    vi.advanceTimersByTime(140)
    expect(scroller.scrollTop).toBe(150)
    vi.advanceTimersByTime(200)
    expect(scroller.scrollTop).toBe(180)
  })

  it('writes nothing until 150 ms after the scrollbar is let go', () => {
    const { scroller, owner } = owedDuring((list) => list.owner.holdScrollbar())

    vi.advanceTimersByTime(1000)
    owner.releaseScrollbar()
    vi.advanceTimersByTime(140)
    expect(scroller.scrollTop).toBe(150)
    vi.advanceTimersByTime(200)
    expect(scroller.scrollTop).toBe(180)
  })

  it('still owes a shift that a scroll event meets before its render', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS, true)

    starts[1] = 130
    starts[2] = 230
    scrollTo(160)
    owner.onRender(KEYS, true)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(190)
  })

  it('corrects at rest for a row that mounted mid-scroll at its estimate and grew later', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS, true)
    vi.advanceTimersByTime(400)
    owner.onRender(KEYS, true)

    owner.onSizeChange({ index: 0, key: 'a', start: 0, end: 100, size: 100, lane: 0 }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS, true)

    expect(scroller.scrollTop).toBe(200)
  })
})
