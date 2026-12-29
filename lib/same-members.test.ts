import { describe, expect, it } from 'vitest'

import { sameMembers } from './same-members'

describe('sameMembers', () => {
  it.each<[string[], string[], boolean]>([
    [['a', 'b', 'c'], ['c', 'a', 'b'], true],
    [['a', 'a'], ['a'], true],
    [[], [], true],
    [['a'], ['b'], false],
    [['a', 'b'], ['a', 'c'], false],
    [['a', 'b'], ['a'], false],
    [['a', 'b'], ['a', 'a'], false],
  ])('%j and %j: %s', (a, b, same) => {
    expect(sameMembers(a, b)).toBe(same)
    expect(sameMembers(b, a)).toBe(same)
  })
})
