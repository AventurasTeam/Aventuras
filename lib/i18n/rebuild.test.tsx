// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { appSettingsStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { i18n, t } from './i18n'
import { rebuildInUiLanguage, UiLanguageRebuildRoot } from './rebuild'
import {
  __addTestUiLanguage,
  __resetUiLanguages,
  appliedUiLanguage,
  applyUiLanguage,
} from './ui-language'

const EN = 'Cancel'
const DE = 'Abbrechen'

let childLanguageAtRender: string[]
let childMounts: number
let aboveMounts: number

// Reads its string once, at mount: a stand-in for a compiled component's cached t() result.
function Child() {
  const [label] = useState(() => t('common:cancel'))
  childLanguageAtRender.push(i18n.language)
  useEffect(() => {
    childMounts += 1
  }, [])
  return <p data-testid="child">{label}</p>
}

// A stand-in for what sits above the root: the boot, the providers, RootLayout's registrations.
function Above({ children }: { children: ReactNode }) {
  useEffect(() => {
    aboveMounts += 1
  }, [])
  return <>{children}</>
}

function mount() {
  return render(
    <Above>
      <UiLanguageRebuildRoot>
        <Child />
      </UiLanguageRebuildRoot>
    </Above>,
  )
}

const shown = () => screen.getByTestId('child').textContent

beforeEach(() => {
  childLanguageAtRender = []
  childMounts = 0
  aboveMounts = 0
  __addTestUiLanguage('de', { common: { cancel: DE } })
})

afterEach(() => {
  cleanup()
  __resetUiLanguages()
  resetAllStores()
})

describe('rebuildInUiLanguage', () => {
  it('remounts the tree under the root, whose first render already reads the new language', () => {
    mount()
    expect(shown()).toBe(EN)
    const rendersBefore = childLanguageAtRender.length

    act(() => {
      rebuildInUiLanguage('de')
    })

    expect(shown()).toBe(DE)
    expect(childLanguageAtRender[rendersBefore]).toBe('de')
    expect(childMounts).toBe(2)
    expect(appliedUiLanguage()).toBe('de')
    expect(i18n.language).toBe('de')
  })

  it('leaves what sits above the root mounted, and module state as it was', async () => {
    expect(
      await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, defaultProviderId: 'p1' })),
    ).toEqual({ status: 'ok' })
    mount()

    act(() => {
      rebuildInUiLanguage('de')
    })

    expect(shown()).toBe(DE)
    expect(aboveMounts).toBe(1)
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('p1')
  })

  it('applies English for a code no bundle has', () => {
    applyUiLanguage('de')
    mount()
    expect(shown()).toBe(DE)

    act(() => {
      rebuildInUiLanguage('zz')
    })

    expect(appliedUiLanguage()).toBe('en')
    expect(i18n.language).toBe('en')
    expect(shown()).toBe(EN)
    expect(childMounts).toBe(2)
  })

  it('remounts nothing for the language already applied', () => {
    mount()

    act(() => {
      rebuildInUiLanguage('en')
    })

    expect(childMounts).toBe(1)
    expect(shown()).toBe(EN)
  })

  it('remounts nothing for a code no bundle has while English is applied', () => {
    mount()

    act(() => {
      rebuildInUiLanguage('zz')
    })

    expect(childMounts).toBe(1)
    expect(appliedUiLanguage()).toBe('en')
  })
})
