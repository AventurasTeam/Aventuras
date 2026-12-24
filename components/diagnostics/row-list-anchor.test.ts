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

  function listOf(starts: number[], keys = KEYS) {
    const scroller = { scrollTop: 0, scrollHeight: 10_000, clientHeight: 400 }
    const rowOf = (index: number) =>
      keys[index] === undefined
        ? undefined
        : { key: keys[index], start: starts[index]!, end: starts[index + 1] ?? 10_000 }
    const unmeasured = new Set<string>()
    const track = { settled: true, drawn: true }
    const owner = createScrollOwner({
      scroller: () => (track.drawn ? (scroller as HTMLElement) : null),
      indexOf: (key) => keys.indexOf(key),
      rowOf,
      rowAt: (offset) => rowOf(starts.findLastIndex((start) => start <= offset)),
      settled: () => track.settled,
      isMeasured: (key) => !unmeasured.has(key),
    })
    const scrollTo = (offset: number) => {
      scroller.scrollTop = offset
      owner.onScroll()
    }
    return { scroller, starts, unmeasured, track, owner, scrollTo }
  }

  /** Scrolled down long ago, with a row of 30 added above during what `gesture` starts. */
  function owedDuring(gesture: (list: ReturnType<typeof listOf>) => void) {
    const list = listOf([0, 100, 200])
    list.scrollTo(150)
    list.owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    gesture(list)
    list.starts[1] = 130
    list.starts[2] = 230
    list.owner.onRender(KEYS)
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

  it('writes nothing on a resize until the finger has been up for 150 ms', () => {
    const { target, lift } = liftableTouch()
    const { scroller, owner } = owedDuring(({ owner: list }) => list.holdTouch(target))

    owner.onResize()
    vi.advanceTimersByTime(1000)
    expect(scroller.scrollTop).toBe(150)
    lift()
    vi.advanceTimersByTime(140)
    owner.onResize()
    expect(scroller.scrollTop).toBe(150)
    vi.advanceTimersByTime(200)
    expect(scroller.scrollTop).toBe(180)
  })

  it('pays on a resize what fell due while the list was not drawn', () => {
    const list = listOf([0, 100, 200])
    list.scrollTo(150)
    list.owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    list.track.drawn = false
    list.starts[1] = 130
    list.starts[2] = 230
    list.owner.onRender(KEYS)
    expect(list.scroller.scrollTop).toBe(150)

    list.track.drawn = true
    list.owner.onResize()

    expect(list.scroller.scrollTop).toBe(180)
  })

  it('holds the row a scroll landed on that no event told of', () => {
    const list = listOf([0, 100, 200])
    list.owner.onRender(KEYS)
    list.scroller.scrollTop = 150
    list.owner.onResize()

    list.starts[1] = 130
    list.starts[2] = 230
    list.owner.onRender(KEYS)

    expect(list.scroller.scrollTop).toBe(180)
  })

  it('still owes a shift that such a scroll meets before its render', () => {
    const list = listOf([0, 100, 200])
    list.scrollTo(150)
    list.owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    list.starts[1] = 130
    list.starts[2] = 230
    list.track.settled = false
    list.scroller.scrollTop = 250
    list.owner.onResize()
    expect(list.scroller.scrollTop).toBe(250)

    list.track.settled = true
    list.owner.onRender(KEYS)

    expect(list.scroller.scrollTop).toBe(280)
  })

  it('holds the row such a scroll landed on after paying for an insert as well', () => {
    const list = listOf([0, 100, 400])
    list.unmeasured.add('a')
    list.scrollTo(450)
    list.owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    list.track.drawn = false
    list.starts.splice(0, 3, 30, 130, 430)
    list.owner.onRender(KEYS)
    list.scroller.scrollTop = 50
    list.track.drawn = true
    list.owner.onResize()
    expect(list.scroller.scrollTop).toBe(80)

    // Row a, now at the top of the view, takes its height: what is below it moves.
    list.starts.splice(0, 3, 30, 160, 460)
    list.owner.onRender(KEYS)

    expect(list.scroller.scrollTop).toBe(80)
  })

  it('keeps holding the row after a closed one through a resize while rows above it measure', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 400])
    unmeasured.add('a')
    scrollTo(350)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    starts[2] = 140
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(90)

    owner.onResize()
    starts[1] = 130
    starts[2] = 170
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(120)
  })

  it('owes nothing for a row growing below the top of the view, whatever is owed already', () => {
    const { target, lift } = liftableTouch()
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    owner.holdTouch(target)
    scrollTo(150)
    owner.onRender(KEYS)

    starts[1] = 300
    starts[2] = 400
    owner.onRender(KEYS)
    scrollTo(350)
    owner.onRender(KEYS)
    starts[2] = 450
    owner.onRender(KEYS)
    lift()
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(550)
  })

  it('lets the first height of the row a scroll lands on go by, even one ending above the view', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 200])
    unmeasured.add('b')
    scrollTo(150)
    owner.onRender(KEYS)

    owner.onMeasure({ index: 1, key: 'b', start: 100, end: 200, size: 100, lane: 0 }, -60)
    starts[2] = 140
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(150)
  })

  it('holds the row at the top of the view after the browser settled a whole correction', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 400])
    scroller.scrollHeight = 750
    scrollTo(350)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    // Row b closes at the very end of the list, which the browser clamps to its new end.
    starts[2] = 140
    scroller.scrollHeight = 490
    scroller.scrollTop = 90
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(90)

    // It opens again, below the top of the view.
    starts[2] = 400
    scroller.scrollHeight = 750
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(90)
  })

  it('keeps holding the row after a closed one while a finger delays the correction', () => {
    const { target, lift } = liftableTouch()
    const { scroller, starts, owner, scrollTo } = listOf([0, 300, 400])
    owner.holdTouch(target)
    scrollTo(290)
    owner.onRender(KEYS)

    // Row a closes from 300 to 40, then row b opens by 50.
    starts[1] = 40
    starts[2] = 140
    owner.onRender(KEYS)
    owner.onRender(KEYS)
    starts[2] = 190
    owner.onRender(KEYS)
    lift()
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(30)
  })

  it('stays at the top it landed on while the rows there take their heights', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 400])
    unmeasured.add('a')
    scrollTo(250)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    starts[2] = 140
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(0)

    starts[1] = 130
    starts[2] = 170
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(0)
  })

  it('takes no shrink near the end of the list for a clamp after its own correction', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 400])
    unmeasured.add('a')
    scrollTo(350)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    starts[2] = 140
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(90)

    // Row a measures 20 shorter, and the list now ends exactly at the bottom of the view.
    starts[1] = 80
    starts[2] = 120
    scroller.scrollHeight = 490
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(70)
  })

  it('waits for no row below the view before it holds the one at the top again', () => {
    const keys = ['0', '1', '2', '3', '4', '5', '6', '7', '8', 'tall', 'next']
    const starts = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 2000]
    const { scroller, unmeasured, owner, scrollTo } = listOf(starts, keys)
    for (const key of ['6', '7', '8']) unmeasured.add(key)
    scrollTo(1200)
    owner.onRender(keys)
    vi.advanceTimersByTime(400)

    // The tall row closes from 1100 to 40: rows 1 to 5 are in view, 6 to 8 below it.
    starts[10] = 940
    owner.onRender(keys)
    expect(scroller.scrollTop).toBe(140)

    // Row 5 opens by 50.
    for (let index = 6; index <= 10; index += 1) starts[index]! += 50
    owner.onRender(keys)
    expect(scroller.scrollTop).toBe(140)
  })

  it('counts a shift measured but not rendered when the rest window ends', () => {
    const { scroller, starts, track, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)

    // The list is still as long as it was rendered, so its end could refuse a write.
    starts[1] = 150
    starts[2] = 250
    track.settled = false
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(150)

    track.settled = true
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(200)
  })

  it('still owes a shift that a scroll event meets before its render', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)

    starts[1] = 130
    starts[2] = 230
    scrollTo(160)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(190)
  })

  it('counts the height of a row an insert revealed, however many renders come before it', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 200])
    unmeasured.add('a')
    scrollTo(150)
    owner.onRender(['b', 'c'])

    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a', start: 0, end: 130, size: 130, lane: 0 }, -20)
    starts[1] = 110
    starts[2] = 210
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(160)
  })

  it('lets a height go by for a row that once mounted too briefly to be measured', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 200])
    unmeasured.add('a')
    scrollTo(150)
    vi.advanceTimersByTime(1000)
    owner.onRender(KEYS)
    owner.onRender(['b', 'c'])

    scrollTo(149)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a', start: 0, end: 100, size: 100, lane: 0 }, -20)
    starts[1] = 80
    starts[2] = 180
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(149)
  })

  it('corrects at rest for a row that mounted mid-scroll at its estimate and grew later', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 200])
    unmeasured.add('a')
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    owner.onRender(KEYS)
    unmeasured.delete('a')

    owner.onMeasure({ index: 0, key: 'a', start: 0, end: 100, size: 100, lane: 0 }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(200)
  })

  it('corrects for a row that measured at its estimate mid-scroll and grew before the rest', () => {
    const { scroller, starts, unmeasured, owner, scrollTo } = listOf([0, 100, 200])
    unmeasured.add('a')
    scrollTo(150)
    owner.onRender(KEYS)
    unmeasured.delete('a')
    owner.onMeasure({ index: 0, key: 'a', start: 0, end: 100, size: 100, lane: 0 }, 0)

    owner.onMeasure({ index: 0, key: 'a', start: 0, end: 100, size: 100, lane: 0 }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(200)
  })
})
