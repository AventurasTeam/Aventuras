import { describe, expect, it } from 'vitest'

import type { CapabilityOverride } from '@/lib/db'

import { matryoshkaBadge, matryoshkaSecondaryAction } from './matryoshka-badge'

describe('matryoshkaBadge — state', () => {
  it('reads unconfigured with nothing detected and no Matryoshka override', () => {
    expect(matryoshkaBadge(undefined, undefined, undefined)).toEqual({
      state: 'unconfigured',
      rungs: [],
      mismatch: false,
    })
    expect(matryoshkaBadge({ embedding: true }, { embedding: true }, 768).state).toBe(
      'unconfigured',
    )
  })

  it('reads detection that says off as unconfigured', () => {
    expect(matryoshkaBadge({ matryoshkaSupported: false }, undefined, undefined).state).toBe(
      'unconfigured',
    )
  })

  it('reads detected when detection says supported', () => {
    expect(
      matryoshkaBadge({ matryoshkaSupported: true, matryoshkaDims: [512, 256] }, undefined, 1536),
    ).toEqual({ state: 'detected', rungs: [256, 512], mismatch: false })
  })

  it('reads set by you for an override of true, or for rungs alone', () => {
    expect(
      matryoshkaBadge(undefined, { matryoshkaSupported: true, matryoshkaDims: [256] }, undefined)
        .state,
    ).toBe('set-by-you')
    expect(
      matryoshkaBadge({ matryoshkaSupported: true }, { matryoshkaDims: [128] }, undefined).state,
    ).toBe('set-by-you')
  })

  it('reads disabled by you for an override of false, whatever detection says', () => {
    expect(
      matryoshkaBadge(
        { matryoshkaSupported: true, matryoshkaDims: [256] },
        { matryoshkaSupported: false },
        1536,
      ),
    ).toEqual({ state: 'disabled-by-you', rungs: [256], mismatch: false })
  })
})

describe('matryoshkaBadge — rungs', () => {
  it("takes the override's rungs over detection's", () => {
    expect(
      matryoshkaBadge(
        { matryoshkaSupported: true, matryoshkaDims: [256, 512] },
        { matryoshkaDims: [128] },
        undefined,
      ).rungs,
    ).toEqual([128])
  })

  it('keeps positive integers once, ascending', () => {
    expect(
      matryoshkaBadge(
        { matryoshkaSupported: true, matryoshkaDims: [1024, 256, 1024, 0, -64, 12.5] },
        undefined,
        undefined,
      ).rungs,
    ).toEqual([256, 1024])
  })
})

describe('matryoshkaBadge — mismatch', () => {
  it('warns when every rung is at or above the known native', () => {
    expect(
      matryoshkaBadge(undefined, { matryoshkaSupported: true, matryoshkaDims: [1536, 2048] }, 1536)
        .mismatch,
    ).toBe(true)
  })

  it.each([
    ['one rung is below native', { matryoshkaSupported: true, matryoshkaDims: [512, 2048] }, 1536],
    ['native is unknown', { matryoshkaSupported: true, matryoshkaDims: [2048] }, undefined],
    ['there are no rungs', { matryoshkaSupported: true }, 1536],
    ['Matryoshka is off', { matryoshkaSupported: false, matryoshkaDims: [2048] }, 1536],
  ] as [string, CapabilityOverride, number | undefined][])(
    'does not warn when %s',
    (_label, override, nativeDim) => {
      expect(matryoshkaBadge(undefined, override, nativeDim).mismatch).toBe(false)
    },
  )
})

describe('matryoshkaSecondaryAction', () => {
  it('offers nothing without a Matryoshka override, an `embedding` one included', () => {
    expect(matryoshkaSecondaryAction({ matryoshkaSupported: true }, undefined)).toBeNull()
    expect(matryoshkaSecondaryAction({ matryoshkaSupported: true }, { embedding: true })).toBeNull()
  })

  it.each([
    ['says on', { matryoshkaSupported: true }],
    ['says off', { matryoshkaSupported: false }],
    ['lists rungs', { matryoshkaDims: [256] }],
  ])('offers Reset to detected over detection that %s', (_label, detected) => {
    expect(matryoshkaSecondaryAction(detected, { matryoshkaDims: [128] })).toBe('reset-to-detected')
  })

  it.each([
    ['no detection', undefined],
    ['detection without Matryoshka keys', { embedding: true }],
    ['an empty detected rung list', { matryoshkaDims: [] }],
  ])('offers Clear with %s', (_label, detected) => {
    expect(matryoshkaSecondaryAction(detected, { matryoshkaSupported: true })).toBe('clear')
  })
})
