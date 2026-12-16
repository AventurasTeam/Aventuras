import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'
import { i18n } from '@/lib/i18n'

import {
  parseWindowInput,
  rowWindow,
  windowChipLabel,
  windowSaveEnabled,
  windowSecondaryAction,
  type WindowSecondaryAction,
} from './window-chip'

const MODEL = 'llama3.1:70b'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:11434/v1',
  favoriteModelIds: [],
}

const DETECTED: ProviderInstance = {
  ...LOCAL,
  cachedModels: [{ id: MODEL, capabilities: { contextWindow: 65_536 }, listed: true }],
}

const UNKNOWN_WINDOW = {
  window: { tokens: null, source: 'unknown' },
  configured: undefined,
  detected: undefined,
}

describe('rowWindow', () => {
  it('reads unknown for a model with neither figure', () => {
    const provider: ProviderInstance = { ...LOCAL, customModelIds: [MODEL] }
    expect(rowWindow(provider, MODEL)).toStrictEqual(UNKNOWN_WINDOW)
  })

  it('reads the detected figure from the cached entry', () => {
    expect(rowWindow(DETECTED, MODEL)).toStrictEqual({
      window: { tokens: 65_536, source: 'detected' },
      configured: undefined,
      detected: 65_536,
    })
  })

  it("reads the user's figure over a detected one, and reports both", () => {
    const provider: ProviderInstance = { ...DETECTED, contextWindowOverrides: { [MODEL]: 32_768 } }
    expect(rowWindow(provider, MODEL)).toStrictEqual({
      window: { tokens: 32_768, source: 'configured' },
      configured: 32_768,
      detected: 65_536,
    })
  })

  it("reads a custom id's figure from the provider, with no catalog entry", () => {
    const provider: ProviderInstance = {
      ...LOCAL,
      customModelIds: ['my-finetune'],
      contextWindowOverrides: { 'my-finetune': 8_192 },
    }
    expect(rowWindow(provider, 'my-finetune')).toStrictEqual({
      window: { tokens: 8_192, source: 'configured' },
      configured: 8_192,
      detected: undefined,
    })
  })

  it('reads a cached entry with no capabilities as unknown', () => {
    const provider: ProviderInstance = { ...LOCAL, cachedModels: [{ id: MODEL, listed: true }] }
    expect(rowWindow(provider, MODEL)).toStrictEqual(UNKNOWN_WINDOW)
  })

  it("never reads another model's figures", () => {
    const provider: ProviderInstance = {
      ...DETECTED,
      contextWindowOverrides: { other: 4_096 },
    }
    expect(rowWindow(provider, 'other-model')).toStrictEqual(UNKNOWN_WINDOW)
  })

  it.each(['constructor', 'toString', 'hasOwnProperty', 'valueOf'])(
    'reads %s as a plain id, never as Object.prototype',
    (id) => {
      const provider: ProviderInstance = {
        ...DETECTED,
        contextWindowOverrides: {},
        capabilityOverrides: {},
      }
      expect(rowWindow(provider, id)).toStrictEqual(UNKNOWN_WINDOW)
    },
  )

  it("reads an own `constructor` key as that model's figure", () => {
    const provider: ProviderInstance = {
      ...LOCAL,
      customModelIds: ['constructor'],
      contextWindowOverrides: { constructor: 4_096 },
    }
    expect(rowWindow(provider, 'constructor')).toStrictEqual({
      window: { tokens: 4_096, source: 'configured' },
      configured: 4_096,
      detected: undefined,
    })
  })
})

describe('windowChipLabel', () => {
  it.each<[number, string]>([
    [65_536, '64k'],
    [200_000, '200k'],
    [131_072, '128k'],
    [1_048_576, '1M'],
    [1_000_000, '1M'],
    [900, '900'],
  ])('labels the pinned figure %i as %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })

  it.each<[number, string]>([
    [128_000, '128k'],
    [256_000, '256k'],
    [1_024_000, '1M'],
  ])('reads %i, a multiple of both 1,000 and 1,024, in decimal: %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })

  it.each<[number, string]>([
    [1_024, '1k'],
    [32_768, '32k'],
    [262_144, '256k'],
    [1_536, '1.5k'],
    [1_572_864, '1.5M'],
    [2_097_152, '2M'],
  ])('reads %i in binary thousands: %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })

  it.each<[number, string]>([
    [1_022_976, '999k'],
    [1_025_024, '1M'],
    [1_035_264, '1M'],
    [1_047_552, '1M'],
    [2_048_000, '2M'],
  ])('reads %i in millions only once its thousands would take four digits: %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })

  it.each<[number, string]>([
    [1_000, '1k'],
    [1_500, '1.5k'],
    [1_234, '1.2k'],
    [16_385, '16.4k'],
    [999_949, '999.9k'],
    [999_960, '1M'],
    [2_000_000, '2M'],
    [1, '1'],
    [999, '999'],
  ])('reads %i in decimal: %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })

  it.each<[number, string]>([
    [100_500, '100.5k'],
    [1_000_000_000, '1000M'],
    [1_500_000_000, '1500M'],
  ])('reads %i in English with a decimal point and no grouping: %s', (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })
})

describe('windowChipLabel — in a locale with its own suffixes and decimal comma', () => {
  const LANG = 'de'

  beforeAll(() => {
    i18n.addResourceBundle(
      LANG,
      'settings',
      {
        providers: {
          models: {
            window: {
              chip: {
                tokensLabel: '{{value, number}} Tok.',
                thousandsLabel: '{{value, number}} Tsd.',
                millionsLabel: '{{value, number}} Mio.',
              },
            },
          },
        },
      },
      true,
      true,
    )
  })

  beforeEach(async () => {
    await i18n.changeLanguage(LANG)
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it.each<[number, string]>([
    [900, '900 Tok.'],
    [100_500, '100,5 Tsd.'],
    [65_536, '64 Tsd.'],
    [1_572_864, '1,5 Mio.'],
    [2_000_000, '2 Mio.'],
  ])("reads %i through the locale's copy: %s", (tokens, label) => {
    expect(windowChipLabel(tokens)).toBe(label)
  })
})

describe('parseWindowInput', () => {
  it.each(['32768', ' 32768 ', '\t32768\n'])('accepts %j', (raw) => {
    expect(parseWindowInput(raw)).toBe(32_768)
  })

  it('accepts the largest safe integer', () => {
    expect(parseWindowInput(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER)
  })

  it.each([
    '',
    '   ',
    '0',
    '-1',
    '1.5',
    'abc',
    '2 ** 53',
    String(2 ** 53),
    '32,768',
    '32.768',
    '128k',
    '1e5',
    '+5',
    '0x10',
    'Infinity',
    '１２３',
  ])('refuses %j, never storing part of it', (raw) => {
    expect(parseWindowInput(raw)).toBeNull()
  })
})

describe('windowSaveEnabled', () => {
  it('enables Save for a valid figure that differs from the stored one', () => {
    expect(windowSaveEnabled('32768', undefined)).toBe(true)
    expect(windowSaveEnabled('65536', 32_768)).toBe(true)
  })

  it('disables Save for an empty or unchanged figure', () => {
    expect(windowSaveEnabled('', undefined)).toBe(false)
    expect(windowSaveEnabled('32768', 32_768)).toBe(false)
    expect(windowSaveEnabled(' 32768 ', 32_768)).toBe(false)
  })

  it.each(['32,768', '128k', '1e5', '0', '-1', '1.5', 'abc', '2 ** 53'])(
    'disables Save for %j',
    (raw) => {
      expect(windowSaveEnabled(raw, undefined)).toBe(false)
    },
  )
})

describe('windowSecondaryAction', () => {
  it.each<[number | undefined, number | undefined, WindowSecondaryAction | null]>([
    [32_768, 65_536, 'reset-to-detected'],
    [32_768, undefined, 'clear'],
    [undefined, 65_536, 'clear-detected'],
    [undefined, undefined, null],
  ])('configured %s, detected %s: %s', (configured, detected, action) => {
    expect(windowSecondaryAction(configured, detected)).toBe(action)
  })
})
