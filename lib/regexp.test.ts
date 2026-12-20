import { describe, expect, it } from 'vitest'

import { escapeRegExp } from './regexp'

describe('escapeRegExp', () => {
  const METACHARACTERS = '.*+?^${}()|[]\\/'

  it('matches every metacharacter literally', () => {
    const pattern = new RegExp(`^${escapeRegExp(METACHARACTERS)}$`)
    expect(pattern.test(METACHARACTERS)).toBe(true)
  })

  it.each([
    ['a.b', 'axb'],
    ['a+', 'aa'],
    ['(x|y)', 'x'],
    ['[ab]', 'a'],
    ['a{2}', 'aa'],
    ['a\\d', 'a1'],
    ['^a$', 'a'],
  ])('%s does not match %s as a pattern would', (literal, lookalike) => {
    const pattern = new RegExp(`^${escapeRegExp(literal)}$`)
    expect(pattern.test(lookalike)).toBe(false)
    expect(pattern.test(literal)).toBe(true)
  })

  it('leaves text without metacharacters as it is', () => {
    expect(escapeRegExp('Courier’s Blade 12')).toBe('Courier’s Blade 12')
  })
})
