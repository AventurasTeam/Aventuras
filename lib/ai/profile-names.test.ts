import { describe, expect, it } from 'vitest'

import { sameProfileName as sameFromBarrel } from '@/lib/ai'

import { sameProfileName } from './profile-names'

describe('sameProfileName', () => {
  it.each([
    ['Fast tasks ', 'fast tasks', true],
    ['Éclair', 'éclair', true],
    ['Fast tasks', 'Fast  tasks', false],
    ['', '   ', true],
  ])('%j and %j: %s', (a, b, same) => {
    expect(sameProfileName(a, b)).toBe(same)
  })

  it('is exported from the lib/ai barrel', () => {
    expect(sameFromBarrel).toBe(sameProfileName)
  })
})
