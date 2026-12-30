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

  function listOf(starts: number[], rowKeys: readonly string[] = KEYS) {
    const scroller = { scrollTop: 0, scrollHeight: 10_000, clientHeight: 400 }
    const keys = [...rowKeys]
    const rows = () =>
      keys.map((key, index) => ({
        key,
        start: starts[index]!,
        end: starts[index + 1] ?? 10_000,
      }))
    const track = { settled: true, drawn: true }
    const owner = createScrollOwner({
      scroller: () => (track.drawn ? (scroller as HTMLElement) : null),
      rows,
      rowAt: (offset) => rows().findLast(({ start }) => start <= offset),
      settled: () => track.settled,
      measure: () => {},
    })
    const scrollTo = (offset: number) => {
      scroller.scrollTop = offset
      owner.onScroll()
    }
    /** `insert` adds a row of `height` at `index`, `remove` takes one away by key; both render. */
    const insert = (key: string, index: number, height: number) => {
      keys.splice(index, 0, key)
      starts.splice(index + 1, 0, starts[index]! + height)
      for (let at = index + 2; at < starts.length; at += 1) starts[at]! += height
      owner.onRender(keys)
    }
    const remove = (key: string) => {
      const index = keys.indexOf(key)
      const height = (starts[index + 1] ?? starts[index]!) - starts[index]!
      keys.splice(index, 1)
      starts.splice(index, 1)
      for (let at = index; at < starts.length; at += 1) starts[at]! -= height
      owner.onRender(keys)
    }
    return { scroller, starts, track, owner, scrollTo, insert, remove }
  }

  /** Scrolled down long ago; row a grows by 30 during what `gesture` starts. */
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
    const end = (type: 'touchend' | 'touchcancel', left: number, from: EventTarget = target) => {
      const event = Object.assign(new Event(type), { targetTouches: Array(left).fill({}) })
      if (from !== target) Object.defineProperty(event, 'target', { value: from })
      target.dispatchEvent(event)
    }
    return { target, end, lift: () => end('touchend', 0) }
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
    const { scroller } = owedDuring(({ owner, scrollTo }) => {
      owner.holdTouch(target)
      scrollTo(150)
    })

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
    const { scroller, owner } = owedDuring((list) => {
      list.owner.holdTouch(target)
      list.scrollTo(150)
    })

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
    list.scrollTo(450)
    list.owner.onRender(['b', 'c'])
    vi.advanceTimersByTime(1000)
    list.track.drawn = false
    list.starts.splice(0, 3, 30, 130, 430)
    list.owner.onRender(['b', 'c'])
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
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 400])
    scrollTo(350)
    owner.onRender(['b', 'c'])
    vi.advanceTimersByTime(1000)
    starts[2] = 140
    owner.onRender(['b', 'c'])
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
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)

    owner.onMeasure({ index: 1, key: 'b' }, -60)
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
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 400])
    scrollTo(250)
    owner.onRender(['b', 'c'])
    vi.advanceTimersByTime(400)

    starts[2] = 140
    owner.onRender(['b', 'c'])
    expect(scroller.scrollTop).toBe(0)

    starts[1] = 130
    starts[2] = 170
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(0)
  })

  it('takes no shrink near the end of the list for a clamp after its own correction', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 400])
    scrollTo(350)
    owner.onRender(['b', 'c'])
    vi.advanceTimersByTime(400)

    starts[2] = 140
    owner.onRender(['b', 'c'])
    expect(scroller.scrollTop).toBe(90)

    // Row a measures 20 shorter, and the list now ends exactly at the bottom of the view.
    starts[1] = 80
    starts[2] = 120
    scroller.scrollHeight = 490
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(70)
  })

  it('brings the header of a row closed from inside a body past the view to its top', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 2000])
    scrollTo(1200)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    // Row c was 800 below the top of a view of 400.
    starts[2] = 140
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(100)

    // Row a grows by 50: the closed row holds now.
    starts[1] = 150
    starts[2] = 190
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(150)
  })

  it('tells by the view it had whether the next row was in it, for a row closed while covered', () => {
    const { scroller, starts, track, owner, scrollTo } = listOf([0, 100, 400])
    scrollTo(350)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    track.drawn = false
    starts[2] = 140
    owner.onRender(KEYS)
    track.drawn = true
    owner.onResize()

    expect(scroller.scrollTop).toBe(90)
  })

  it('holds the next row there is when the one at the top leaves', () => {
    const { scroller, owner, scrollTo, remove } = listOf([0, 100, 200, 300], ['a', 'b', 'c', 'd'])
    owner.onRender(['a', 'b'])
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    remove('b')
    expect(scroller.scrollTop).toBe(50)

    // Row c, 50 below the top of the view, with a now above it.
    remove('a')
    expect(scroller.scrollTop).toBe(0)
  })

  it('brings the next row there is to the top of the view if it was below it', () => {
    const list = listOf([0, 100, 200, 900, 1000], ['a', 'b', 'c', 'd', 'e'])
    list.owner.onRender(['a', 'b'])
    list.scrollTo(150)
    list.owner.onRender(KEYS)
    list.track.settled = false
    list.remove('b')
    vi.advanceTimersByTime(400)
    list.track.settled = true
    list.remove('c')

    expect(list.scroller.scrollTop).toBe(100)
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
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(['b', 'c'])

    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a' }, -20)
    starts[1] = 110
    starts[2] = 210
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(160)
  })

  it('lets a height go by for a row that once mounted too briefly to be measured', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    vi.advanceTimersByTime(1000)
    owner.onRender(KEYS)
    owner.onRender(['b', 'c'])

    scrollTo(149)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a' }, -20)
    starts[1] = 80
    starts[2] = 180
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(149)
  })

  it('corrects at rest for a row that mounted mid-scroll at its estimate and grew later', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    owner.onRender(KEYS)

    owner.onMeasure({ index: 0, key: 'a' }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(200)
  })

  it('corrects for a row that measured at its estimate mid-scroll and grew before the rest', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a' }, 0)

    owner.onMeasure({ index: 0, key: 'a' }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(200)
  })

  it('lets the first height of a row the scroll brings back go by, whatever it was before', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    owner.onRender(KEYS)
    scrollTo(150)
    owner.onRender(['b', 'c'])
    vi.advanceTimersByTime(1000)

    scrollTo(149)
    owner.onRender(KEYS)
    owner.onMeasure({ index: 0, key: 'a' }, -20)
    starts[1] = 80
    starts[2] = 180
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(149)
  })

  it('stays where a scroll landed in a row that turns out far shorter, and holds what is there', () => {
    const starts = [0, 100, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700]
    const { scroller, owner, scrollTo } = listOf(starts, [...'abcdefghij'])
    owner.onRender(['a'])
    scrollTo(650)
    owner.onRender(['a', 'b', 'c', 'd', 'e', 'f'])
    owner.onMeasure({ index: 1, key: 'b' }, -800)
    for (let index = 2; index < starts.length; index += 1) starts[index]! -= 800
    owner.onRender(['a', 'b', 'c', 'd', 'e', 'f'])
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(650)

    // Row g, now at the top of the view, opens; then row a grows.
    for (let index = 7; index < starts.length; index += 1) starts[index]! += 50
    owner.onRender(['f', 'g', 'h'])
    expect(scroller.scrollTop).toBe(650)
    for (let index = 1; index < starts.length; index += 1) starts[index]! += 30
    owner.onRender(['f', 'g', 'h'])
    expect(scroller.scrollTop).toBe(680)
  })

  it('counts the height of a kept row that mounts mid-scroll', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(['b', 'c'])
    owner.onRender(KEYS, new Set(['a']))
    owner.onMeasure({ index: 0, key: 'a' }, 50)
    starts[1] = 150
    starts[2] = 250
    owner.onRender(KEYS, new Set(['a']))
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(200)
  })

  describe('scrolling up with something owed', () => {
    /** A finger down with row d, of rows of 100, at the top of the view. */
    function heldOnD() {
      const { target, lift } = liftableTouch()
      const list = listOf([0, 100, 200, 300, 400], ['a', 'b', 'c', 'd', 'e'])
      const mounted = ['b', 'c', 'd', 'e']
      list.owner.onRender(['a', 'b'])
      list.owner.holdTouch(target)
      list.scrollTo(350)
      list.owner.onRender(mounted)
      const rest = () => {
        lift()
        vi.advanceTimersByTime(400)
        return list.scroller.scrollTop
      }
      return { ...list, mounted, rest }
    }

    it('still owes a row above the old one what pushed it', () => {
      const { insert, scrollTo, rest } = heldOnD()
      insert('new', 0, 60)
      scrollTo(270)
      expect(rest()).toBe(330)
    })

    it('owes nothing among the rows that came, but what comes after the scroll reached them', () => {
      const { insert, scrollTo, rest } = heldOnD()
      insert('new-0', 0, 60)
      insert('new-1', 0, 60)
      insert('new-2', 0, 60)
      scrollTo(70)
      insert('new-3', 0, 60)
      scrollTo(125)
      expect(rest()).toBe(185)
    })

    it('owes nothing on a scroll on up through rows that keep coming', () => {
      const { insert, scrollTo, rest } = heldOnD()
      insert('new-0', 0, 60)
      insert('new-1', 0, 60)
      scrollTo(70)
      insert('new-2', 0, 60)
      insert('new-3', 0, 60)
      scrollTo(40)
      expect(rest()).toBe(40)
    })

    it('owes nothing to a row that came in the gesture, though it was read before the next', () => {
      const { insert, scrollTo, rest } = heldOnD()
      for (const key of ['new-0', 'new-1', 'new-2']) insert(key, 0, 60)
      scrollTo(130)
      insert('new-3', 0, 60)
      scrollTo(125)
      expect(rest()).toBe(125)
    })

    it.each([
      ['', 0],
      [' and it grew below the reader', 500],
    ])(
      'brings the header of a row closed from inside back, though rows came above it%s',
      (_, grown) => {
        const { target, lift } = liftableTouch()
        const { scroller, starts, owner, scrollTo, insert } = listOf(
          [0, 100, 3100, 3200],
          [...'abcd'],
        )
        const growB = (height: number) => {
          for (const index of [3, 4]) starts[index]! += height
          owner.onRender(['new', ...'abcd'])
        }
        owner.onRender([...'abcd'])
        owner.holdTouch(target)
        scrollTo(1500)
        insert('new', 0, 60)
        growB(grown)
        growB(-2900 - grown)
        lift()
        vi.advanceTimersByTime(400)
        expect(scroller.scrollTop).toBe(160)
      },
    )

    it('owes a row above a late one only what came above both', () => {
      const { insert, scrollTo, rest } = heldOnD()
      insert('new', 0, 60)
      insert('late', 3, 40)
      scrollTo(170)
      expect(rest()).toBe(230)
    })

    /** A finger down over 20 rows of 100, row b of which changes height by `growB`. */
    function heldOverRows() {
      const keys = [...'abcdefghijklmnopqrst']
      const starts = keys.map((_, index) => index * 100)
      const { scroller, owner, scrollTo } = listOf(starts, keys)
      const { target, lift } = liftableTouch()
      owner.onRender(keys)
      owner.holdTouch(target)
      const growB = (height: number) => {
        for (let index = 2; index < starts.length; index += 1) starts[index]! += height
        owner.onRender(keys)
      }
      const rest = () => {
        lift()
        vi.advanceTimersByTime(400)
        return scroller.scrollTop
      }
      return { scrollTo, growB, rest }
    }

    /** A finger down over rows of 100, row c at the top of the view, and 60 px owed to it. */
    function owedOverRows() {
      const keys = [...'abcdefghijklmnopqrst']
      const starts = keys.map((_, index) => index * 100)
      const { scroller, owner, scrollTo, insert } = listOf(starts, keys)
      const { target, lift } = liftableTouch()
      owner.onRender(keys)
      owner.holdTouch(target)
      scrollTo(250)
      insert('new', 0, 60)
      const order = ['new', ...keys]
      /** As the list tells it: the measurement, then the render it leads to. */
      const resize = (key: string, delta: number) => {
        const index = order.indexOf(key)
        owner.onMeasure({ index, key }, delta)
        for (let at = index + 1; at < starts.length; at += 1) starts[at]! += delta
        owner.onRender(order)
      }
      const rest = () => {
        lift()
        vi.advanceTimersByTime(400)
        return scroller.scrollTop
      }
      return { scrollTo, resize, rest }
    }

    it('owes all of it past a row that closed in view meanwhile', () => {
      const { scrollTo, resize, rest } = owedOverRows()
      resize('e', -40)
      scrollTo(1010)
      scrollTo(890)
      expect(rest()).toBe(950)
    })

    it('owes what a row took by closing above the reader, though it opened below him', () => {
      const { scrollTo, resize, rest } = owedOverRows()
      resize('e', 900)
      scrollTo(1950)
      resize('e', -900)
      scrollTo(1830)
      expect(rest()).toBe(990)
    })

    it('owes what a row took by closing, though it opened in the same gesture', () => {
      const { scrollTo, growB, rest } = heldOverRows()
      scrollTo(150)
      growB(900)
      scrollTo(1350)
      growB(-900)
      scrollTo(1330)
      expect(rest()).toBe(430)
    })

    it('owes nothing once a row that grew above closes again, and keeps the rows read', () => {
      const { scrollTo, growB, rest } = heldOverRows()
      scrollTo(550)
      growB(3000)
      scrollTo(560)
      growB(-3000)
      expect(rest()).toBe(560)
    })

    it('takes up nothing it dropped on the way back down', () => {
      const { insert, scrollTo, rest } = heldOnD()
      insert('new', 0, 60)
      insert('late', 3, 40)
      scrollTo(170)
      scrollTo(460)
      expect(rest()).toBe(520)
    })

    it('owes all of it inside a row that grew above, as the growth put the reader there', () => {
      const { starts, owner, scrollTo, mounted, rest } = heldOnD()
      for (const index of [2, 3, 4]) starts[index]! += 500
      owner.onRender(mounted)
      scrollTo(340)
      expect(rest()).toBe(840)
    })

    it('owes nothing past a row that grew above', () => {
      const { starts, owner, scrollTo, mounted, rest } = heldOnD()
      for (const index of [2, 3, 4]) starts[index]! += 500
      owner.onRender(mounted)
      scrollTo(50)
      expect(rest()).toBe(50)
    })

    it('owes all of it on a scroll down, though a row that grew above fills the view', () => {
      const { starts, owner, scrollTo, mounted, rest } = heldOnD()
      for (const index of [2, 3, 4]) starts[index]! += 500
      owner.onRender(mounted)
      scrollTo(360)
      expect(rest()).toBe(860)
    })

    it('owes all of it on a scroll down, though the rows that came fill the view', () => {
      const { insert, scrollTo, rest } = heldOnD()
      for (const key of ['new-0', 'new-1', 'new-2', 'new-3']) insert(key, 0, 100)
      scrollTo(360)
      expect(rest()).toBe(760)
    })

    it('owes no height that went by in the top row itself', () => {
      const { starts, owner, insert, scrollTo, mounted, rest } = heldOnD()
      insert('new', 0, 60)
      owner.onRender(mounted)
      scrollTo(240)
      owner.onRender(['a', ...mounted])
      owner.onMeasure({ index: 1, key: 'a' }, -20)
      for (const index of [2, 3, 4, 5]) starts[index]! -= 20
      owner.onRender(['a', ...mounted])
      scrollTo(130)
      expect(rest()).toBe(190)
    })

    it('owes no height that went by', () => {
      const { starts, owner, insert, scrollTo, mounted, rest } = heldOnD()
      insert('new', 0, 60)
      owner.onRender(mounted)
      scrollTo(340)
      owner.onRender(['a', ...mounted])
      owner.onMeasure({ index: 1, key: 'a' }, -20)
      for (const index of [2, 3, 4, 5]) starts[index]! -= 20
      owner.onRender(['a', ...mounted])
      scrollTo(230)
      expect(rest()).toBe(290)
    })
  })

  it('owes the rows that landed while it was suspended what comes after', () => {
    const { scroller, owner, insert, scrollTo } = listOf([0, 100, 200])
    const { target, lift } = liftableTouch()
    owner.onRender(KEYS)
    owner.holdTouch(target)
    owner.suspend(true)
    insert('new-0', 0, 60)
    insert('new-1', 0, 60)
    scroller.scrollTop = 100
    owner.suspend(false)
    insert('new-2', 0, 60)
    scrollTo(90)
    lift()
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(150)
  })

  it('holds the row at the top, not the last sliver of the one above it', () => {
    const { scroller, owner, insert, scrollTo } = listOf([0, 100, 200])
    owner.onRender(KEYS)
    scrollTo(199.6)
    vi.advanceTimersByTime(400)
    insert('late', 2, 40)

    expect(scroller.scrollTop).toBeCloseTo(239.6)
  })

  it('waits for no row below the view before it holds the one at the top again', () => {
    const keys = Array.from({ length: 16 }, (_, index) => `${index}`)
    // Row 1 is open, 700 taller than the others.
    const starts = keys.map((_, index) => index * 100 + (index > 1 ? 700 : 0))
    const { scroller, owner, scrollTo } = listOf(starts, keys)
    const { target, lift } = liftableTouch()
    owner.onRender(['0', '1'])
    owner.holdTouch(target)
    scrollTo(1350)
    owner.onRender(['1', '6', '7', '8', '9', '10'])

    // It closes, and the finger scrolls on: paying puts row 13, now at the top, below the view.
    for (let index = 2; index < starts.length; index += 1) starts[index]! -= 700
    owner.onRender(['1', '6', '7', '8', '9', '10'])
    scrollTo(1355)
    lift()
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(655)

    owner.onRender(['1', '6', '7', '8', '9', '10'])
    // Row 8 opens, in view.
    for (let index = 9; index < starts.length; index += 1) starts[index]! += 50
    owner.onRender(['1', '6', '7', '8', '9', '10'])
    expect(scroller.scrollTop).toBe(655)
  })

  it('counts anew in each gesture', () => {
    const { scroller, starts, owner, scrollTo, insert } = listOf(
      [0, 100, 200, 300],
      ['a', 'b', 'c', 'd'],
    )
    owner.onRender(['a'])
    scrollTo(250)
    owner.onRender(['a', 'b', 'c'])
    owner.onMeasure({ index: 1, key: 'b' }, 20)
    starts[2]! += 20
    starts[3]! += 20
    owner.onRender(['a', 'b', 'c'])
    insert('new-0', 0, 60)
    insert('new-1', 0, 60)
    scrollTo(70)
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(70)

    // Now row new-1 is one of the list's own, and the height row b took is its height.
    scrollTo(75)
    insert('new-2', 0, 60)
    scrollTo(70)
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(130)
    scrollTo(500)
    insert('new-3', 0, 60)
    scrollTo(470)
    vi.advanceTimersByTime(400)
    expect(scroller.scrollTop).toBe(530)
  })

  it('pays at once after a tap that scrolled nothing', () => {
    const { target, lift } = liftableTouch()
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(1000)
    owner.holdTouch(target)
    lift()

    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(180)
  })

  it('waits for the last finger, whichever of its events and targets end first', () => {
    const first = liftableTouch()
    const second = liftableTouch()
    const { scroller } = owedDuring(({ owner }) => {
      owner.holdTouch(first.target)
      owner.holdTouch(second.target)
    })
    const settles = () => {
      vi.advanceTimersByTime(400)
      return scroller.scrollTop
    }

    second.lift()
    expect(settles()).toBe(150)
    // Another finger's end, on an element inside this one's.
    first.end('touchend', 0, new EventTarget())
    expect(settles()).toBe(150)
    // One of two on the same element.
    first.end('touchend', 1)
    expect(settles()).toBe(150)
    first.end('touchcancel', 0)
    expect(settles()).toBe(180)
  })

  it('still owes what comes after the last row leaves from under a finger', () => {
    const { target, lift } = liftableTouch()
    const { scroller, owner, scrollTo, insert, remove } = listOf([0, 100, 200])
    owner.onRender(['a'])
    owner.holdTouch(target)
    scrollTo(250)
    owner.onRender(KEYS)
    insert('new-0', 0, 30)
    remove('c')
    insert('new-1', 0, 30)
    lift()
    vi.advanceTimersByTime(400)

    expect(scroller.scrollTop).toBe(310)
  })

  it("takes the browser's clamp for no scroll of the user's", () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 300, 400])
    scrollTo(350)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)

    starts[1] = 100
    starts[2] = 200
    scroller.scrollHeight = 550
    scroller.scrollTop = 150
    owner.onRender(KEYS)
    owner.onScroll()
    starts[1] = 130
    starts[2] = 230
    scroller.scrollHeight = 10_000
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(180)
  })

  it('leaves the offset alone while suspended, and owes nothing for that time', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    owner.onRender(KEYS)
    owner.suspend(true)
    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(150)

    scroller.scrollTop = 235
    owner.suspend(false)
    owner.onRender(KEYS)
    expect(scroller.scrollTop).toBe(235)
  })

  it('forgives nothing when resumed without having been suspended', () => {
    const { scroller, starts, track, owner, scrollTo } = listOf([0, 100, 200])
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    starts[1] = 130
    starts[2] = 230
    track.settled = false
    owner.onRender(KEYS)
    owner.suspend(false)
    track.settled = true
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(180)
  })

  it("tells the user's own scroll from the time it is suspended", () => {
    const { owner } = listOf([0, 100, 200])
    owner.markInput()
    for (const input of [owner.markInput, owner.holdScrollbar]) {
      owner.suspend(true)
      expect(owner.isTakenOver()).toBe(false)
      input()
      expect(owner.isTakenOver()).toBe(true)
      owner.suspend(false)
    }
  })

  it("takes a suspended scroll for no scroll of the user's", () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    owner.suspend(true)
    scrollTo(150)
    owner.suspend(false)
    owner.onRender(KEYS)
    starts[1] = 130
    starts[2] = 230
    owner.onRender(KEYS)

    expect(scroller.scrollTop).toBe(180)
  })

  it('carries over the part of a pixel the scroller rounds away', () => {
    const { scroller, starts, owner, scrollTo } = listOf([0, 100, 200])
    let offset = 0
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => offset,
      set: (next: number) => void (offset = Math.floor(next)),
    })
    scrollTo(150)
    owner.onRender(KEYS)
    vi.advanceTimersByTime(400)
    for (const start of [130.6, 161.2]) {
      starts[1] = start
      starts[2] = start + 100
      owner.onRender(KEYS)
    }

    expect(offset).toBe(211)
  })
})
