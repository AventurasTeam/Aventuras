// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { useHeldItems } from './use-held-items'

type Item = { key: string; text: string }
type Props = { items: readonly Item[]; held: boolean }

const item = (key: string, text = key): Item => ({ key, text })
const keyOf = ({ key }: Item) => key
const PANE = ['timeline', 'calls', 'call-1', 'logs', 'log-1'].map((key) => item(key))
const [TIMELINE, CALLS, CALL, LOGS, LOG] = PANE as [Item, Item, Item, Item, Item]

function renderHeld(items: readonly Item[], held = false) {
  const { result, rerender } = renderHook(
    (props: Props) => useHeldItems(props.items, keyOf, props.held),
    { initialProps: { items, held } },
  )
  return {
    shown: () => result.current,
    show: (next: readonly Item[], nextHeld: boolean) => rerender({ items: next, held: nextHeld }),
  }
}

afterEach(cleanup)

describe('useHeldItems', () => {
  it('hands back the items themselves while not held', () => {
    const { shown, show } = renderHeld(PANE)
    expect(shown()).toBe(PANE)
    const next = [...PANE, item('log-2')]
    show(next, false)
    expect(shown()).toBe(next)
  })

  it('keeps the same list while 40 items land among its own, in one render or in many', () => {
    const { shown, show } = renderHeld(PANE)
    show(PANE, true)
    const landed = Array.from({ length: 40 }, (_, index) => item(`call-new-${index}`))
    for (let count = 1; count <= 40; count += 1) {
      show([TIMELINE, CALLS, ...landed.slice(0, count), CALL, LOGS, LOG], true)
      expect(shown()).toBe(PANE)
    }
    show([TIMELINE, CALLS, CALL, LOGS, ...landed, LOG], true)
    expect(shown()).toBe(PANE)
  })

  it("shows an item's newest value in its old place, whatever order the source takes", () => {
    const { shown, show } = renderHeld(PANE)
    show(PANE, true)
    const heading = item('calls', 'Calls (2)')
    const done = item('call-1', '200')
    show([LOG, item('call-2'), done, heading, TIMELINE, LOGS], true)
    expect(shown()).toEqual([TIMELINE, heading, done, LOGS, LOG])
  })

  it('keeps an item that has gone, at the last value it had under the hold', () => {
    const { shown, show } = renderHeld(PANE)
    show(PANE, true)
    const done = item('call-1', '200')
    show([TIMELINE, CALLS, done, LOGS, LOG], true)
    show([TIMELINE, CALLS, LOGS], true)
    expect(shown()).toEqual([TIMELINE, CALLS, done, LOGS, LOG])

    const back = item('call-1', 'ERR')
    show([TIMELINE, CALLS, back, LOGS], true)
    expect(shown()).toEqual([TIMELINE, CALLS, back, LOGS, LOG])
  })

  it('gives the items again on release, and the next hold starts from those', () => {
    const { shown, show } = renderHeld(PANE)
    show(PANE, true)
    const next = [TIMELINE, CALLS, item('call-2'), LOGS]
    show(next, true)
    show(next, false)
    expect(shown()).toBe(next)

    show(next, true)
    show(PANE, true)
    expect(shown()).toBe(next)
  })

  it('leaves out what lands in the very render that starts the hold', () => {
    const { shown, show } = renderHeld(PANE)
    show([item('call-2'), ...PANE], true)
    expect(shown()).toBe(PANE)
  })

  it('holds the first items it is given when it mounts held', () => {
    const { shown, show } = renderHeld(PANE, true)
    show([item('call-2'), ...PANE], true)
    expect(shown()).toBe(PANE)
  })

  // A host that builds its items anew each render must not loop on them.
  it('settles for items that change identity with every render', () => {
    const { result, rerender } = renderHook(() =>
      useHeldItems(
        PANE.map((entry) => ({ ...entry })),
        keyOf,
        true,
      ),
    )
    expect(result.current).toEqual(PANE)
    // Only from the second render on do they differ from what the hold has.
    rerender()
    expect(result.current).toEqual(PANE)
  })
})
