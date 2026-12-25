import { describe, expect, it } from 'vitest'

import { deltaRowKey } from './delta-key'

describe('deltaRowKey', () => {
  it("tells a fork's copy from the delta it copies, which has the same id", () => {
    expect(deltaRowKey({ branchId: 'br_main', id: 'delta_1' })).toBe('br_main:delta_1')
    expect(deltaRowKey({ branchId: 'br_fork', id: 'delta_1' })).toBe('br_fork:delta_1')
  })
})
