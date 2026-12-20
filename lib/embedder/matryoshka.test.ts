import { describe, expect, it } from 'vitest'

import {
  clampEffectiveDim,
  dimLadder,
  disclosureVisible,
  parseMatryoshkaRungs,
  planMatryoshkaWrite,
  preselectedDim,
  storagePreviewBytes,
  suggestedDim,
  validateCustomDim,
} from './matryoshka'

describe('dimLadder', () => {
  it('is empty when the model declares no rungs', () => {
    expect(dimLadder(undefined)).toEqual([])
    expect(dimLadder({ matryoshkaSupported: true })).toEqual([])
    expect(dimLadder({ matryoshkaSupported: true, matryoshkaDims: [] })).toEqual([])
  })

  it('sorts, dedupes and keeps only the rungs below a known native dim', () => {
    expect(dimLadder({ matryoshkaDims: [1024, 256, 1024, 3072], embeddingDim: 3072 })).toEqual([
      256, 1024,
    ])
  })

  it('keeps every positive rung while the native dim is unknown', () => {
    expect(dimLadder({ matryoshkaDims: [1024, 256, 1024, 3072] })).toEqual([256, 1024, 3072])
  })

  it('drops detected rungs that are not positive integers', () => {
    expect(
      dimLadder({ matryoshkaDims: [0, -256, 512.5, Number.NaN, 768], embeddingDim: 1536 }),
    ).toEqual([768])
  })
})

describe('disclosureVisible', () => {
  const caps = { matryoshkaSupported: true, embeddingDim: 1536, matryoshkaDims: [512] }

  it('shows for a provider model with Matryoshka, a probed native dim and a rung below it', () => {
    expect(disclosureVisible({ embeddingBackend: 'provider' }, caps)).toBe(true)
  })

  it('hides when any one of the four conditions is missing', () => {
    expect(disclosureVisible({ embeddingBackend: 'local' }, caps)).toBe(false)
    expect(
      disclosureVisible(
        { embeddingBackend: 'provider' },
        { embeddingDim: 1536, matryoshkaDims: [512] },
      ),
    ).toBe(false)
    expect(
      disclosureVisible(
        { embeddingBackend: 'provider' },
        { matryoshkaSupported: true, matryoshkaDims: [512] },
      ),
    ).toBe(false)
    expect(
      disclosureVisible({ embeddingBackend: 'provider' }, { ...caps, matryoshkaDims: [1536] }),
    ).toBe(false)
    expect(disclosureVisible({ embeddingBackend: 'provider' }, undefined)).toBe(false)
  })
})

describe('suggestedDim', () => {
  it('suggests the smallest rung at or above 512 on mobile, and native on desktop', () => {
    expect(suggestedDim([256, 512, 1024], 'mobile')).toBe(512)
    expect(suggestedDim([256, 512, 1024], 'desktop')).toBeNull()
  })

  it('falls back to the largest rung on mobile when none reaches 512', () => {
    expect(suggestedDim([128, 256], 'mobile')).toBe(256)
  })

  it('suggests nothing from an empty ladder', () => {
    expect(suggestedDim([], 'mobile')).toBeNull()
  })
})

describe('storagePreviewBytes', () => {
  it('is dim × 4 bytes × 2250 projected rows', () => {
    expect(storagePreviewBytes(1024)).toBe(9_216_000)
  })
})

describe('validateCustomDim', () => {
  it('accepts a whole number strictly below the native dim', () => {
    expect(validateCustomDim('1535', 1536)).toEqual({ ok: true, dim: 1535 })
    expect(validateCustomDim(' 1 ', 1536)).toEqual({ ok: true, dim: 1 })
  })

  it('rejects the native dim itself and anything above it', () => {
    expect(validateCustomDim('1536', 1536)).toEqual({ ok: false, reason: 'not-below-native' })
    expect(validateCustomDim('4096', 1536)).toEqual({ ok: false, reason: 'not-below-native' })
  })

  it('names what is wrong with an unparseable draft', () => {
    expect(validateCustomDim('', 1536)).toEqual({ ok: false, reason: 'empty' })
    expect(validateCustomDim('12.5', 1536)).toEqual({ ok: false, reason: 'not-integer' })
    expect(validateCustomDim('0', 1536)).toEqual({ ok: false, reason: 'not-positive' })
  })

  it('rejects any dim while the native dim is unknown', () => {
    expect(validateCustomDim('512', undefined)).toEqual({ ok: false, reason: 'native-unknown' })
  })
})

describe('clampEffectiveDim', () => {
  it('keeps a dim strictly below the native dim', () => {
    expect(clampEffectiveDim(512, 1536)).toBe(512)
    expect(clampEffectiveDim(1535, 1536)).toBe(1535)
  })

  it('resolves native, above native, an unknown native and null to null', () => {
    expect(clampEffectiveDim(1536, 1536)).toBeNull()
    expect(clampEffectiveDim(2048, 1536)).toBeNull()
    expect(clampEffectiveDim(512, undefined)).toBeNull()
    expect(clampEffectiveDim(null, 1536)).toBeNull()
  })
})

describe('preselectedDim', () => {
  it('takes a stored dim the model serves over the suggestion', () => {
    expect(preselectedDim(512, 1536, 768)).toBe(512)
  })

  it('falls back to the suggestion for a stored dim at or above native, or none stored', () => {
    expect(preselectedDim(1536, 1536, 768)).toBe(768)
    expect(preselectedDim(2048, 1536, 768)).toBe(768)
    expect(preselectedDim(undefined, 1536, 768)).toBe(768)
    expect(preselectedDim(null, 1536, null)).toBeNull()
  })

  it('falls back to the suggestion while the native dim is unprobed', () => {
    expect(preselectedDim(512, undefined, 768)).toBe(768)
  })
})

describe('parseMatryoshkaRungs', () => {
  it('splits on commas and whitespace, dedupes and sorts', () => {
    expect(parseMatryoshkaRungs('1024, 256  512,512', 1536)).toEqual({
      ok: true,
      rungs: [256, 512, 1024],
    })
    expect(parseMatryoshkaRungs('1535', 1536)).toEqual({ ok: true, rungs: [1535] })
  })

  it('names the token that is not a whole number', () => {
    expect(parseMatryoshkaRungs('256, abc', 1536)).toEqual({
      ok: false,
      reason: 'not-integer',
      token: 'abc',
    })
    expect(parseMatryoshkaRungs('256 12.5', undefined)).toEqual({
      ok: false,
      reason: 'not-integer',
      token: '12.5',
    })
  })

  it('rejects a whole number the settings schema cannot hold', () => {
    expect(parseMatryoshkaRungs('99999999999999999999', undefined)).toEqual({
      ok: false,
      reason: 'not-integer',
      token: '99999999999999999999',
    })
  })

  it('names a zero rung', () => {
    expect(parseMatryoshkaRungs('0, 256', 1536)).toEqual({
      ok: false,
      reason: 'not-positive',
      token: '0',
    })
  })

  it('requires at least one rung', () => {
    expect(parseMatryoshkaRungs('', 1536)).toEqual({ ok: false, reason: 'empty' })
    expect(parseMatryoshkaRungs(' ,  , ', 1536)).toEqual({ ok: false, reason: 'empty' })
  })

  it('rejects rungs at or above a known native dim, naming it and them', () => {
    expect(parseMatryoshkaRungs('512, 1536', 1536)).toEqual({
      ok: false,
      reason: 'not-below-native',
      nativeDim: 1536,
      offending: [1536],
    })
    expect(parseMatryoshkaRungs('2048 512 1536', 1536)).toEqual({
      ok: false,
      reason: 'not-below-native',
      nativeDim: 1536,
      offending: [1536, 2048],
    })
  })

  it('accepts any positive rungs while the native dim is unknown', () => {
    expect(parseMatryoshkaRungs('512, 1536', undefined)).toEqual({
      ok: true,
      rungs: [512, 1536],
    })
  })
})

describe('planMatryoshkaWrite', () => {
  it('turning it off over a detected-on model stores false and drops the rungs', () => {
    expect(
      planMatryoshkaWrite({ matryoshkaSupported: true }, { kind: 'save', enabled: false }),
    ).toEqual({ set: { matryoshkaSupported: false }, remove: ['matryoshkaDims'] })
  })

  it('turning it off with nothing detected on removes both keys', () => {
    expect(planMatryoshkaWrite(undefined, { kind: 'save', enabled: false })).toEqual({
      remove: ['matryoshkaSupported', 'matryoshkaDims'],
    })
    expect(
      planMatryoshkaWrite({ matryoshkaSupported: false }, { kind: 'save', enabled: false }),
    ).toEqual({ remove: ['matryoshkaSupported', 'matryoshkaDims'] })
  })

  it('Reset to detected and Clear both remove both keys', () => {
    expect(planMatryoshkaWrite({ matryoshkaSupported: true }, { kind: 'reset' })).toEqual({
      remove: ['matryoshkaSupported', 'matryoshkaDims'],
    })
    expect(planMatryoshkaWrite(undefined, { kind: 'reset' })).toEqual({
      remove: ['matryoshkaSupported', 'matryoshkaDims'],
    })
  })

  it('turning it on writes the flag and the rungs', () => {
    expect(
      planMatryoshkaWrite(undefined, { kind: 'save', enabled: true, rungs: [256, 512] }),
    ).toEqual({ set: { matryoshkaSupported: true, matryoshkaDims: [256, 512] } })
  })
})
