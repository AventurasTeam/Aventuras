import { describe, expect, it } from 'vitest'

import type { Tier } from '@/hooks/use-tier'

import { entryCardHead, readerBandOf, type ReaderBand } from './entry-card-head'

const reply = { metaLine: true, tier: 'desktop', band: 'wide' } as const

// Tailwind's spacing unit is 4 px; no padding class is no padding.
const paddingPx = (line: string) => 4 * Number(/\bpr-(\d+)\b/.exec(line)?.[1] ?? 0)

describe('entryCardHead', () => {
  it.each([1, 2, 3, 4, 5, 6, 7])(
    'clears a cluster of %i actions at comfortable density',
    (actions) => {
      // 28 px actions 2 px apart, their right edge 8 px into the card's 16 px padding.
      const reach = actions * 28 + (actions - 1) * 2 - 8
      expect(paddingPx(entryCardHead({ ...reply, actions }).line)).toBeGreaterThanOrEqual(reach)
    },
  )

  it('leaves the whole line to a card without actions', () => {
    expect(paddingPx(entryCardHead({ ...reply, actions: 0 }).line)).toBe(0)
  })

  it.each(['phone', 'tablet', 'desktop'] as const)(
    'floors the meta line at one icon action on %s, whatever it holds',
    (tier) => {
      for (const actions of [0, 6])
        expect(entryCardHead({ ...reply, tier, actions }).line).toContain('min-h-icon-action-sm')
    },
  )

  it('leaves the head of a user or system entry its own height, gap and no count line', () => {
    const head = entryCardHead({ metaLine: false, tier: 'phone', band: 'narrow', actions: 3 })
    expect(head.line).not.toContain('min-h-')
    expect(head.line).toContain('gap-2')
    expect(head.countOwnLine).toBe(false)
  })

  it('gives the count its own line on phone and in a reader short of room for it', () => {
    const own = (tier: Tier, band: ReaderBand) =>
      entryCardHead({ ...reply, tier, band, actions: 6 }).countOwnLine
    expect(own('phone', 'wide')).toBe(true)
    expect(own('tablet', 'medium')).toBe(true)
    expect(own('desktop', 'narrow')).toBe(true)
    expect(own('tablet', 'wide')).toBe(false)
    expect(own('desktop', 'wide')).toBe(false)
  })

  it('stands the icons and the actions edge to edge in a narrow reader, streaming card included', () => {
    for (const actions of [0, 4, 5, 6]) {
      const head = entryCardHead({ ...reply, band: 'narrow', actions })
      expect(head.line).toContain('gap-0')
      expect(head.actions).toBe('gap-0')
    }
    const medium = entryCardHead({ ...reply, band: 'medium', actions: 6 })
    expect(medium.line).toContain('gap-2')
    expect(medium.actions).toBe('gap-0.5')
  })

  it('leaves the glyph out in a narrow reader alone, from six actions up', () => {
    const glyphs = (band: ReaderBand) =>
      [0, 4, 5, 6, 7].map((actions) => entryCardHead({ ...reply, band, actions }).glyph)
    expect(glyphs('narrow')).toEqual([true, true, true, false, false])
    expect(glyphs('medium')).toEqual([true, true, true, true, true])
  })
})

describe('readerBandOf', () => {
  it('changes at 360 and at 590 px alone', () => {
    expect([1, 320, 359].map(readerBandOf)).toEqual(['narrow', 'narrow', 'narrow'])
    expect([360, 390, 589].map(readerBandOf)).toEqual(['medium', 'medium', 'medium'])
    expect([590, 1200].map(readerBandOf)).toEqual(['wide', 'wide'])
  })
})
