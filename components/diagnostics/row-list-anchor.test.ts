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

// What the plays can't time: a scroll event between a measurement and its render, and a row whose
// first height is exactly its estimate.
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
