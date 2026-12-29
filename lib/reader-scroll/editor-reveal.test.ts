import { describe, expect, it } from 'vitest'

import { editorRevealDelta } from './editor-reveal'

const VIEW = { top: 100, bottom: 400 }

describe('editorRevealDelta', () => {
  it('scrolls down until the bottom of the row is in view, though its top goes', () => {
    expect(editorRevealDelta({ top: 350, bottom: 450 }, VIEW, true)).toBe(50)
    expect(editorRevealDelta({ top: 120, bottom: 600 }, VIEW, true)).toBe(200)
  })

  it('scrolls up to the top of a row that fits', () => {
    expect(editorRevealDelta({ top: 40, bottom: 200 }, VIEW, true)).toBe(-60)
  })

  it('scrolls a taller row up no further than its bottom allows', () => {
    expect(editorRevealDelta({ top: -200, bottom: 250 }, VIEW, true)).toBe(-150)
  })

  it('leaves the top of the row alone where the user scrolled it off', () => {
    expect(editorRevealDelta({ top: 40, bottom: 200 }, VIEW, false)).toBe(0)
    expect(editorRevealDelta({ top: 350, bottom: 450 }, VIEW, false)).toBe(50)
  })

  it('holds a row already in view', () => {
    expect(editorRevealDelta({ top: 150, bottom: 300 }, VIEW, true)).toBe(0)
    expect(editorRevealDelta({ top: 100, bottom: 400 }, VIEW, true)).toBe(0)
  })
})
