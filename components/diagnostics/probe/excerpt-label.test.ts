import { describe, expect, it } from 'vitest'

import { excerptLabel } from './excerpt-label'

describe('excerptLabel', () => {
  it('puts a value under the cap on one line, with no ellipsis', () => {
    expect(excerptLabel('I knock twice.\n\nThen   I wait.')).toBe('I knock twice. Then I wait.')
  })

  it('ends a value that fills the cap with an ellipsis, even an action of exactly 120 characters', () => {
    expect(excerptLabel('a'.repeat(120))).toBe(`${'a'.repeat(120)}…`)
  })

  it('leaves a value one short of the cap as it is', () => {
    expect(excerptLabel('a'.repeat(119))).toBe('a'.repeat(119))
  })

  it('keeps the ellipsis of a cut excerpt that collapsing its whitespace makes shorter', () => {
    expect(excerptLabel(`\n${'a'.repeat(119)}`)).toBe(`${'a'.repeat(119)}…`)
  })

  it('counts an astral character at the edge as one', () => {
    expect(excerptLabel(`${'a'.repeat(118)}🗝`)).toBe(`${'a'.repeat(118)}🗝`)
    expect(excerptLabel(`${'a'.repeat(119)}🗝`)).toBe(`${'a'.repeat(119)}🗝…`)
  })

  it('has nothing for a value with no words, however long', () => {
    expect(excerptLabel('')).toBe('')
    expect(excerptLabel(' \n '.repeat(40))).toBe('')
  })
})
