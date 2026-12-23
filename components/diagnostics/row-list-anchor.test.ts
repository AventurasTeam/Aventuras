import { describe, expect, it } from 'vitest'

import { anchoredScrollTop } from './row-list-anchor'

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
