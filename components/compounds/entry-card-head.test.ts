import { describe, expect, it } from 'vitest'

import { entryCardHead } from './entry-card-head'

const reply = { metaLine: true, tier: 'desktop' } as const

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
        expect(entryCardHead({ metaLine: true, tier, actions }).line).toContain(
          'min-h-icon-action-sm',
        )
    },
  )

  it('leaves the head of a user or system entry its own height and no count line', () => {
    const head = entryCardHead({ metaLine: false, tier: 'phone', actions: 3 })
    expect(head.line).not.toContain('min-h-')
    expect(head.countOwnLine).toBe(false)
  })

  it('gives the count its own line on phone alone', () => {
    const own = (tier: 'phone' | 'tablet' | 'desktop') =>
      entryCardHead({ metaLine: true, tier, actions: 6 }).countOwnLine
    expect([own('phone'), own('tablet'), own('desktop')]).toEqual([true, false, false])
  })
})
