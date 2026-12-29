// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { contrastRatio, themes, type ThemeColorSlots } from '@/lib/themes'

import { TONE_LAYER_CLASS, type RowTone } from './score-table-shared'
import { tinted } from '../fixtures/tinted'

const FILLS = {
  success: '--success',
  warning: '--warning',
  danger: '--danger',
} as const satisfies Record<RowTone, keyof ThemeColorSlots>
const TONES = Object.keys(FILLS) as RowTone[]

const PAIRS = themes.flatMap(({ id, colors }) =>
  TONES.map((tone) => ({
    theme: id,
    tone,
    ratio: contrastRatio(colors['--fg-primary'], tinted(colors[FILLS[tone]], colors['--bg-base'])),
  })),
)

describe('a toned row', () => {
  it.each(TONES)('lays the %s fill at the opacity the ratios are worked at', (tone) => {
    const classes = TONE_LAYER_CLASS[tone].split(' ')
    expect(classes).toContain(`bg-${tone}`)
    expect(classes).toContain('opacity-[.12]')
  })

  it.each(PAIRS)('keeps its primary text readable in $theme: $tone', ({ ratio }) => {
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })
})
