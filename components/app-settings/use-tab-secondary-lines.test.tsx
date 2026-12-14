// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { __addTestUiLanguage, __resetUiLanguages } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'
import { ThemeProvider, themes } from '@/lib/themes'

import { useAppSettingsSecondaryLines } from './use-tab-secondary-lines'

function underTheme(initialThemeId: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <ThemeProvider initialThemeId={initialThemeId}>{children}</ThemeProvider>
  }
}

async function storeUiLanguage(uiLanguage: string) {
  expect(await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, uiLanguage }))).toEqual({
    status: 'ok',
  })
}

const lines = () =>
  renderHook(() => useAppSettingsSecondaryLines(), { wrapper: underTheme('parchment') })

afterEach(() => {
  cleanup()
  appSettingsStore.__reset()
  __resetUiLanguages()
})

describe('useAppSettingsSecondaryLines', () => {
  it("names the theme in effect for the stored 'system', never 'system'", () => {
    const { result } = renderHook(() => useAppSettingsSecondaryLines(), {
      wrapper: underTheme('system'),
    })
    const line = result.current.appearance
    expect(line).toBeDefined()
    expect(themes.map((theme) => theme.name)).toContain(line)
    expect(line?.toLowerCase()).not.toContain('system')
  })

  it('names a stored theme by its name, not its id', () => {
    const { result } = renderHook(() => useAppSettingsSecondaryLines(), {
      wrapper: underTheme('catppuccin-mocha'),
    })
    expect(result.current.appearance).toBe('Catppuccin Mocha')
  })

  it('gives Appearance and Language a line', () => {
    const { result } = lines()
    expect(Object.keys(result.current)).toEqual(['appearance', 'language'])
  })

  it('reads a stored en as en', async () => {
    await storeUiLanguage('en')
    expect(lines().result.current.language).toBe('en')
  })

  it('reads a stored code no bundle has as en, the language the app runs it in', async () => {
    await storeUiLanguage('zz')
    expect(lines().result.current.language).toBe('en')
  })

  // A pick in the Language tab shows here at once, while the UI waits for the next start.
  it('follows the stored code as it changes', async () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    await storeUiLanguage('zz')
    const { result } = lines()
    expect(result.current.language).toBe('en')

    await act(async () => {
      await storeUiLanguage('de')
    })

    expect(result.current.language).toBe('de')
  })
})
