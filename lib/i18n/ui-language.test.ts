import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import commonEn from '@/locales/en/common.json'

import { BUNDLED_UI_LANGUAGES, i18n, t } from './i18n'
import {
  __addTestUiLanguage,
  __resetUiLanguages,
  __withTestUiLanguage,
  appliedUiLanguage,
  applyUiLanguage,
  bundledUiLanguages,
  FALLBACK_UI_LANGUAGE,
  isBundledUiLanguage,
  resolveOsUiLanguage,
  resolveStoredUiLanguage,
  type UiLanguage,
} from './ui-language'

const LOCALES_DIR = fileURLToPath(new URL('../../locales', import.meta.url).href)
const INJECTED: readonly UiLanguage[] = ['en' as UiLanguage, 'de' as UiLanguage]

afterEach(() => {
  __resetUiLanguages()
})

describe('resolveOsUiLanguage', () => {
  it.each<[readonly string[], string]>([
    [['de-AT', 'en-US'], 'de'],
    [['fr-FR', 'en-GB'], 'en'],
    [['fr-FR', 'de-DE'], 'de'],
    [['pt-BR'], 'en'],
    [[], 'en'],
    [['de_AT'], 'de'],
    [['DE-at'], 'de'],
  ])('resolves %j to %s', (tags, expected) => {
    expect(resolveOsUiLanguage(tags, INJECTED)).toBe(expected)
  })
})

describe('resolveStoredUiLanguage', () => {
  it.each<[string, string]>([
    ['de', 'de'],
    ['en', 'en'],
    ['zz', 'en'],
    ['', 'en'],
    ['de-AT', 'en'],
  ])('resolves a stored %j to %s', (code, expected) => {
    expect(resolveStoredUiLanguage(code, INJECTED)).toBe(expected)
  })
})

describe('applyUiLanguage', () => {
  it('switches i18next before it returns and records the language', () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    applyUiLanguage('de')
    expect(i18n.language).toBe('de')
    expect(t('common:languageName')).toBe('Deutsch')
    expect(appliedUiLanguage()).toBe('de')
  })

  it('runs a stored code no bundle has in English', () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    applyUiLanguage('de')
    applyUiLanguage('zz')
    expect(i18n.language).toBe('en')
    expect(appliedUiLanguage()).toBe('en')
  })
})

describe('the document language', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // A stub, so the rest of the file keeps native's missing document.
  it('follows the applied language where a document exists', () => {
    vi.stubGlobal('document', { documentElement: { lang: '' } })
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })

    applyUiLanguage('de')
    expect(document.documentElement.lang).toBe('de')

    applyUiLanguage('zz')
    expect(document.documentElement.lang).toBe('en')
  })
})

describe('the bundled list and its test seam', () => {
  it('counts a test registration until the reset, then forgets its strings', () => {
    __addTestUiLanguage('eo', { common: { languageName: 'Esperanto' } })
    expect(bundledUiLanguages()).toContain('eo')
    expect(isBundledUiLanguage('eo')).toBe(true)
    expect(resolveOsUiLanguage(['eo-001'])).toBe('eo')
    expect(resolveStoredUiLanguage('eo')).toBe('eo')

    __resetUiLanguages()

    expect(bundledUiLanguages()).toEqual(BUNDLED_UI_LANGUAGES)
    expect(isBundledUiLanguage('eo')).toBe(false)
    expect(resolveStoredUiLanguage('eo')).toBe(FALLBACK_UI_LANGUAGE)
    expect(i18n.getResource('eo', 'common', 'languageName')).toBeUndefined()
    expect(i18n.options.ns).toContain('common')
    expect(t('common:cancel')).toBe('Cancel')
  })

  it('undoes a registration over a shipped language without writing into its bundled copy', () => {
    __addTestUiLanguage('en', { common: { cancel: 'Abort', testOnly: 'probe' } })
    expect(t('common:cancel')).toBe('Abort')

    __resetUiLanguages()

    expect(t('common:cancel')).toBe('Cancel')
    expect(i18n.getResource('en', 'common', 'testOnly')).toBeUndefined()
    expect(commonEn.cancel).toBe('Cancel')
    expect(commonEn).not.toHaveProperty('testOnly')
  })

  it('registers and applies a language, and hands back the reset', () => {
    const cleanup = __withTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    expect(appliedUiLanguage()).toBe('de')
    expect(t('common:languageName')).toBe('Deutsch')

    cleanup()

    expect(appliedUiLanguage()).toBe('en')
    expect(isBundledUiLanguage('de')).toBe(false)
  })

  it('registers without applying when asked', () => {
    __withTestUiLanguage('de', { common: { languageName: 'Deutsch' } }, { apply: false })
    expect(isBundledUiLanguage('de')).toBe(true)
    expect(appliedUiLanguage()).toBe('en')
  })

  it('applies English on reset', () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    applyUiLanguage('de')

    __resetUiLanguages()

    expect(i18n.language).toBe('en')
    expect(appliedUiLanguage()).toBe('en')
  })
})

describe('the shipped bundle', () => {
  it('lists exactly the directories under locales/', () => {
    const dirs = readdirSync(LOCALES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    expect([...BUNDLED_UI_LANGUAGES].sort()).toEqual(dirs)
  })

  it.each([...BUNDLED_UI_LANGUAGES])('%s names itself in its common namespace', (code) => {
    const name: unknown = i18n.getResource(code, 'common', 'languageName')
    expect(typeof name).toBe('string')
    expect(String(name).trim()).not.toBe('')
  })

  it('names English "English"', () => {
    expect(t('common:languageName', { lng: 'en' })).toBe('English')
  })
})
