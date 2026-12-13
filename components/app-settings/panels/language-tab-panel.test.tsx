// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LanguageSettingsPanelProps } from '@/components/compounds/language-settings-panel'
import { AppSettingsStaleStoreError } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { __addTestUiLanguage, __resetUiLanguages, appliedUiLanguage, i18n, t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { LanguageTabPanel } from './language-tab-panel'

const setUiLanguage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  setUiLanguage,
}))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }))

// The unit project can't load the panel's chrome (Select); the stub shows the props the tab passes
// and fires the pick.
vi.mock('@/components/compounds/language-settings-panel', () => ({
  LanguageSettingsPanel: (props: LanguageSettingsPanelProps) => (
    <div data-testid="panel" data-value={props.value} data-applied={props.appliedLanguage}>
      <button type="button" onClick={() => props.onChange('de')}>
        pick de
      </button>
    </div>
  ),
}))

const CTX = { db, runInTransaction }

async function storeUiLanguage(uiLanguage: string) {
  expect(await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, uiLanguage }))).toEqual({
    status: 'ok',
  })
}

const panel = () => screen.getByTestId('panel')
const pickDe = () => fireEvent.click(screen.getByRole('button', { name: 'pick de' }))

beforeEach(() => {
  __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
  setUiLanguage.mockReset()
  setUiLanguage.mockResolvedValue(undefined)
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.warning).mockClear()
  vi.spyOn(logger, 'error').mockImplementation(() => {})
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  resetAllStores()
  __resetUiLanguages()
})

describe('LanguageTabPanel', () => {
  it('hands the panel the stored code and the language on screen', async () => {
    await storeUiLanguage('de')
    render(<LanguageTabPanel />)
    expect(panel().getAttribute('data-value')).toBe('de')
    expect(panel().getAttribute('data-applied')).toBe('en')
  })

  it('hands a stored code no bundle has over as English', async () => {
    await storeUiLanguage('zz')
    render(<LanguageTabPanel />)
    expect(panel().getAttribute('data-value')).toBe('en')
  })

  // The restart line shows once the write's re-read changes the stored code; the UI keeps its language.
  it('follows the stored code as it changes while the language on screen stays', async () => {
    await storeUiLanguage('en')
    render(<LanguageTabPanel />)
    expect(panel().getAttribute('data-value')).toBe('en')

    await act(async () => {
      await storeUiLanguage('de')
    })

    expect(panel().getAttribute('data-value')).toBe('de')
    expect(panel().getAttribute('data-applied')).toBe('en')
  })

  // R22: App Settings stores the pick and never applies or rebuilds.
  it('stores a pick on the app database and leaves the language on screen alone', async () => {
    await storeUiLanguage('en')
    render(<LanguageTabPanel />)
    pickDe()
    await act(async () => {})
    expect(setUiLanguage).toHaveBeenCalledExactlyOnceWith('de', CTX)
    expect(appliedUiLanguage()).toBe('en')
    expect(i18n.language).toBe('en')
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('logs a failed write with its code, and says it failed', async () => {
    setUiLanguage.mockRejectedValue(new Error('database is locked'))
    await storeUiLanguage('en')
    render(<LanguageTabPanel />)
    pickDe()
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
    expect(toast.error).toHaveBeenCalledWith(t('settings:language.writeFailed'))
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.ui_language_write_failed', {
      code: 'de',
      error: 'database is locked',
    })
    expect(toast.warning).not.toHaveBeenCalled()
  })

  // The write landed (C2), so the tab says it saved, never that it failed.
  it('shows the stale warning when the write lands but the store is not re-read', async () => {
    setUiLanguage.mockRejectedValue(new AppSettingsStaleStoreError())
    await storeUiLanguage('en')
    render(<LanguageTabPanel />)
    pickDe()
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1))
    expect(toast.warning).toHaveBeenCalledWith(t('settings:save.stale'))
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('action_layer.ui_language_write_stale', {
      code: 'de',
    })
    expect(toast.error).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })
})
