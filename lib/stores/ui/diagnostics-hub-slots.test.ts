import { describe, expect, it } from 'vitest'

import { withoutPendingFocus } from './diagnostics-hub-slots'

describe('withoutPendingFocus', () => {
  it('drops a pending focus with the row its arrival opened, and nothing else', () => {
    expect(withoutPendingFocus({ kind: 'knn', expandedId: 'a', focusId: 'a' })).toEqual({
      kind: 'knn',
      expandedId: null,
      focusId: null,
    })
  })

  it('keeps an open row the pending arrival did not open', () => {
    expect(withoutPendingFocus({ expandedId: 'b', focusId: 'a' })).toEqual({
      expandedId: 'b',
      focusId: null,
    })
  })

  it('keeps the open row once no focus is pending', () => {
    const landed = { expandedId: 'a', focusId: null }
    expect(withoutPendingFocus(landed)).toBe(landed)
  })
})
