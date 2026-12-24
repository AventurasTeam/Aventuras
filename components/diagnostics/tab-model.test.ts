import { describe, expect, it } from 'vitest'

import { emptyStateOf, newestFirst, sameMembers, toggled } from './tab-model'

describe('toggled', () => {
  it('drops a value the list holds and appends one it lacks', () => {
    expect(toggled(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(toggled(['a', 'c'], 'b')).toEqual(['a', 'c', 'b'])
  })
})

describe('sameMembers', () => {
  it('holds in any order, and for two empty selections', () => {
    expect(sameMembers(['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(true)
    expect(sameMembers([], [])).toBe(true)
  })

  it('fails with a value missing, added or swapped', () => {
    expect(sameMembers(['a'], ['a', 'b'])).toBe(false)
    expect(sameMembers(['a', 'b'], ['a'])).toBe(false)
    expect(sameMembers(['a', 'b'], ['a', 'c'])).toBe(false)
  })
})

describe('newestFirst', () => {
  type Row = { id: string; at: number }
  const ids = (rows: readonly Row[]) => newestFirst(rows, (row) => row.at).map((row) => row.id)

  it('places a late row by its time, not at the top', () => {
    const early = { id: 'early', at: 10 }
    const late = { id: 'late', at: 20 }
    const drained = { id: 'drained', at: 15 }
    expect(ids([early, late, drained])).toEqual(['late', 'drained', 'early'])
  })

  it('orders equal times newest-arrived first, the same way as rows append and are replaced', () => {
    const first = { id: 'first', at: 5 }
    const second = { id: 'second', at: 5 }
    const older = { id: 'older', at: 1 }
    const third = { id: 'third', at: 5 }
    expect(ids([first, second, older])).toEqual(['second', 'first', 'older'])
    expect(ids([first, { ...second }, older, third])).toEqual(['third', 'second', 'first', 'older'])
  })

  it('leaves the buffer it was given in place', () => {
    const buffer = [
      { id: 'x', at: 1 },
      { id: 'y', at: 2 },
    ]
    newestFirst(buffer, (row) => row.at)
    expect(buffer.map((row) => row.id)).toEqual(['x', 'y'])
  })
})

describe('emptyStateOf', () => {
  const FILTERED = {
    total: 4,
    visible: 0,
    hiddenFocus: undefined,
    search: 'knn',
    actionId: null,
    othersAtDefault: false,
  }
  const hiddenFocus = { id: 'focus' }

  it('is buffer-empty with no rows, ahead of everything else', () => {
    expect(emptyStateOf({ ...FILTERED, total: 0, actionId: 'act_a', hiddenFocus })).toEqual({
      kind: 'buffer-empty',
    })
  })

  it.each([2, 0])('names the hidden focus ahead of the filters, %i rows visible', (visible) => {
    expect(emptyStateOf({ ...FILTERED, visible, actionId: 'act_a', hiddenFocus })).toEqual({
      kind: 'focus-hidden',
      search: 'knn',
      focus: hiddenFocus,
    })
  })

  it.each([true, false])(
    'names the tag while one is set and nothing shows, the rest at default: %s',
    (othersAtDefault) => {
      expect(emptyStateOf({ ...FILTERED, actionId: 'act_a', othersAtDefault })).toEqual({
        kind: 'filters-with-tag',
        actionId: 'act_a',
        othersAtDefault,
      })
    },
  )

  it('is filters with no tag and nothing shown', () => {
    expect(emptyStateOf(FILTERED)).toEqual({ kind: 'filters' })
  })

  it('is null while rows show', () => {
    expect(emptyStateOf({ ...FILTERED, visible: 1, actionId: 'act_a' })).toBeNull()
  })
})
