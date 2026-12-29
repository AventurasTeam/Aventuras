import { describe, expect, it } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'

import { tinted } from '../fixtures/tinted'

// The panel's column, and the Sheet it moves into on phone.
const SURFACES = ['--bg-base', '--bg-overlay'] as const

const PAIRS = themes.flatMap(({ id, colors }) =>
  SURFACES.map((surface) => ({
    theme: id,
    surface,
    ratio: contrastRatio(colors['--fg-primary'], tinted(colors['--warning'], colors[surface])),
  })),
)

describe("an edited value's label on its tint", () => {
  it.each(PAIRS)('reads in $theme over $surface', ({ ratio }) => {
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })
})
