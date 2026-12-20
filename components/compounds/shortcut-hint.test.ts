import { afterEach, describe, expect, it, vi } from 'vitest'

import { __addTestUiLanguage, __resetUiLanguages, applyUiLanguage } from '@/lib/i18n'

import { shortcutHintFor } from './shortcut-hint'

const platform = vi.hoisted(() => ({ OS: 'web' }))

vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      get OS() {
        return platform.OS
      },
    },
  }
})

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Electron/41.0.0'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Electron/41.0.0'

afterEach(() => {
  vi.unstubAllGlobals()
  platform.OS = 'web'
  __resetUiLanguages()
})

describe('shortcutHintFor', () => {
  it('writes the Ctrl form off Apple platforms', () => {
    vi.stubGlobal('navigator', { userAgent: WINDOWS })
    expect(shortcutHintFor('S')).toBe('Ctrl+S')
  })

  it("names the modifier in the UI's language", () => {
    vi.stubGlobal('navigator', { userAgent: WINDOWS })
    __addTestUiLanguage('de', { common: { shortcutHint: { ctrl: 'Strg+{{key}}' } } })
    applyUiLanguage('de')
    expect(shortcutHintFor('K')).toBe('Strg+K')
  })

  it('keeps ⌘ on Apple platforms, whatever the language', () => {
    vi.stubGlobal('navigator', { userAgent: MAC })
    __addTestUiLanguage('de', { common: { shortcutHint: { ctrl: 'Strg+{{key}}' } } })
    applyUiLanguage('de')
    expect(shortcutHintFor('S')).toBe('⌘S')
  })

  it('gives none on native, where no shortcut is bound', () => {
    platform.OS = 'android'
    vi.stubGlobal('navigator', { userAgent: WINDOWS })
    expect(shortcutHintFor('S')).toBeNull()
  })
})
