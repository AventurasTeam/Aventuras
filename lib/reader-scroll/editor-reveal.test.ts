import { describe, expect, it } from 'vitest'

import { editorRevealDelta } from './editor-reveal'

const VIEW = { top: 100, bottom: 400 }
const reveal = (row: { top: number; bottom: number }, caretTop: number, editorLeft = false) =>
  editorRevealDelta({ row, caretTop, view: VIEW, editorLeft })

describe('editorRevealDelta', () => {
  it('scrolls down until the bottom of the row is in view, though its top goes', () => {
    expect(reveal({ top: 350, bottom: 450 }, 370)).toBe(50)
    expect(reveal({ top: 120, bottom: 600 }, 500)).toBe(200)
  })

  it("stops at the caret's line where it and the bottom of the row don't both fit", () => {
    expect(reveal({ top: 120, bottom: 600 }, 160)).toBe(60)
    expect(reveal({ top: 60, bottom: 600 }, 100)).toBe(0)
  })

  it("scrolls up to the caret's line, though the bottom of the row goes", () => {
    expect(reveal({ top: -200, bottom: 400 }, -160)).toBe(-260)
    expect(reveal({ top: -200, bottom: 600 }, 40)).toBe(-60)
  })

  it('scrolls up to the top of a row that fits', () => {
    expect(reveal({ top: 40, bottom: 200 }, 120)).toBe(-60)
  })

  it('scrolls a taller row up no further than its bottom allows', () => {
    expect(reveal({ top: -200, bottom: 250 }, 180)).toBe(-150)
  })

  it('never scrolls back up to an editor the user scrolled off', () => {
    expect(reveal({ top: 40, bottom: 200 }, 120, true)).toBe(0)
    expect(reveal({ top: -200, bottom: 600 }, 40, true)).toBe(0)
    expect(reveal({ top: 350, bottom: 450 }, 370, true)).toBe(50)
  })

  it('holds a row already in view', () => {
    expect(reveal({ top: 150, bottom: 300 }, 170)).toBe(0)
    expect(reveal({ top: 100, bottom: 400 }, 120)).toBe(0)
  })

  it("puts the caret's line first in a view smaller than the line", () => {
    const view = { top: 100, bottom: 101 }
    const row = { top: 60, bottom: 500 }
    expect(editorRevealDelta({ row, caretTop: 90, view, editorLeft: false })).toBe(-10)
  })
})
