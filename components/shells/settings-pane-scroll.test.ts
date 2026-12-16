import { describe, expect, it } from 'vitest'

import { centredPaneOffset } from './settings-pane-scroll'

const PANE = { y: 100, height: 600 }

describe('centredPaneOffset', () => {
  it('scrolls down to centre a view below the pane centre', () => {
    expect(centredPaneOffset(200, PANE, { y: 900, height: 40 })).toBe(720)
  })

  it('scrolls back up to centre a view above the pane centre', () => {
    expect(centredPaneOffset(500, PANE, { y: 120, height: 40 })).toBe(240)
  })

  it('keeps the offset of a view already centred', () => {
    expect(centredPaneOffset(300, PANE, { y: 380, height: 40 })).toBe(300)
  })

  it('never scrolls above the top for a view the pane can’t centre', () => {
    expect(centredPaneOffset(0, PANE, { y: 50, height: 40 })).toBe(0)
  })
})
