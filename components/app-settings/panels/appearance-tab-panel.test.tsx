// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppearanceSettingsPanelProps } from '@/components/compounds/appearance-settings-panel'
import { AppSettingsStaleStoreError } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction, type Appearance } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'
import { ThemeProvider } from '@/lib/themes'
import { toast } from '@/lib/toast'

import { AppearanceTabPanel } from './appearance-tab-panel'

const writes = vi.hoisted(() => ({
  setAppearanceThemeId: vi.fn(),
  setAppearanceDensity: vi.fn(),
  setReaderFontScale: vi.fn(),
  setAccentOverride: vi.fn(),
  setShowJumpToBottom: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writes,
}))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }))

// The unit project can't load the panel's chrome (ColorPicker); the stub shows the props the tab
// passes and fires each callback.
vi.mock('@/components/compounds/appearance-settings-panel', () => ({
  AppearanceSettingsPanel: (props: AppearanceSettingsPanelProps) => (
    <div
      data-testid="panel"
      data-theme-id={props.themeId}
      data-active-theme-id={props.activeThemeId}
      data-density-setting={props.density}
      data-scale={props.readerFontScale}
      data-accent={String(props.accentOverride)}
      data-jump={String(props.showJumpToBottom)}
    >
      <button type="button" onClick={() => props.onThemeChange('default-dark')}>
        theme
      </button>
      <button type="button" onClick={() => props.onDensityChange('comfortable')}>
        density
      </button>
      <button type="button" onClick={() => props.onReaderFontScaleChange('xl')}>
        scale
      </button>
      <button type="button" onClick={() => props.onAccentChange('#16a34a')}>
        accent
      </button>
      <button type="button" onClick={() => props.onAccentChange(null)}>
        clear accent
      </button>
      <button type="button" onClick={() => props.onShowJumpToBottomChange(false)}>
        jump
      </button>
    </div>
  ),
}))

const CTX = { db, runInTransaction }

async function seed(appearance: Partial<Appearance>) {
  expect(
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      appearance: { ...APP_SETTINGS_DEFAULTS.appearance, ...appearance },
    })),
  ).toEqual({ status: 'ok' })
}

// Parchment is in effect while the store holds 'system', so the two ids can't be confused.
function mount() {
  return render(
    <ThemeProvider initialThemeId="parchment">
      <AppearanceTabPanel />
    </ThemeProvider>,
  )
}

beforeEach(() => {
  for (const write of Object.values(writes)) {
    write.mockReset()
    write.mockResolvedValue(undefined)
  }
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.warning).mockClear()
  vi.spyOn(logger, 'error').mockImplementation(() => {})
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  resetAllStores()
})

describe('AppearanceTabPanel', () => {
  it('hands the panel the stored appearance and the theme in effect', async () => {
    await seed({
      themeId: 'system',
      density: 'comfortable',
      readerFontScale: 'lg',
      accentOverride: '#16a34a',
      showJumpToBottom: false,
    })
    mount()
    const panel = screen.getByTestId('panel')
    expect(panel.getAttribute('data-theme-id')).toBe('system')
    expect(panel.getAttribute('data-active-theme-id')).toBe('parchment')
    expect(panel.getAttribute('data-density-setting')).toBe('comfortable')
    expect(panel.getAttribute('data-scale')).toBe('lg')
    expect(panel.getAttribute('data-accent')).toBe('#16a34a')
    expect(panel.getAttribute('data-jump')).toBe('false')
  })

  it('passes an absent accent as null', async () => {
    await seed({})
    mount()
    expect(screen.getByTestId('panel').getAttribute('data-accent')).toBe('null')
  })

  it('writes each control through its setter on the app database', async () => {
    await seed({})
    mount()
    for (const name of ['theme', 'density', 'scale', 'accent', 'clear accent', 'jump']) {
      fireEvent.click(screen.getByRole('button', { name }))
    }
    await act(async () => {})
    expect(writes.setAppearanceThemeId).toHaveBeenCalledExactlyOnceWith('default-dark', CTX)
    expect(writes.setAppearanceDensity).toHaveBeenCalledExactlyOnceWith('comfortable', CTX)
    expect(writes.setReaderFontScale).toHaveBeenCalledExactlyOnceWith('xl', CTX)
    expect(writes.setAccentOverride).toHaveBeenNthCalledWith(1, '#16a34a', CTX)
    expect(writes.setAccentOverride).toHaveBeenNthCalledWith(2, null, CTX)
    expect(writes.setShowJumpToBottom).toHaveBeenCalledExactlyOnceWith(false, CTX)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it.each([
    ['theme', 'setAppearanceThemeId', 'themeId', 'default-dark'],
    ['density', 'setAppearanceDensity', 'density', 'comfortable'],
    ['scale', 'setReaderFontScale', 'readerFontScale', 'xl'],
    ['accent', 'setAccentOverride', 'accentOverride', '#16a34a'],
    ['jump', 'setShowJumpToBottom', 'showJumpToBottom', false],
  ] as const)(
    'logs a failed %s write with its key and value, and toasts',
    async (button, setter, key, value) => {
      writes[setter].mockRejectedValue(new Error('database is locked'))
      await seed({})
      mount()
      fireEvent.click(screen.getByRole('button', { name: button }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
      expect(toast.error).toHaveBeenCalledWith(t('settings:appearance.writeFailed'))
      expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.appearance_write_failed', {
        key,
        value,
        error: 'database is locked',
      })
      expect(toast.warning).not.toHaveBeenCalled()
    },
  )

  // The write landed (C2), so the tab says it saved, never that it failed.
  it.each([
    ['theme', 'setAppearanceThemeId', 'themeId', 'default-dark'],
    ['density', 'setAppearanceDensity', 'density', 'comfortable'],
    ['scale', 'setReaderFontScale', 'readerFontScale', 'xl'],
    ['accent', 'setAccentOverride', 'accentOverride', '#16a34a'],
    ['jump', 'setShowJumpToBottom', 'showJumpToBottom', false],
  ] as const)(
    'shows the stale warning when the %s write lands but the store is not re-read',
    async (button, setter, key, value) => {
      writes[setter].mockRejectedValue(new AppSettingsStaleStoreError())
      await seed({})
      mount()
      fireEvent.click(screen.getByRole('button', { name: button }))
      await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1))
      expect(toast.warning).toHaveBeenCalledWith(t('settings:save.stale'))
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith('action_layer.appearance_write_stale', {
        key,
        value,
      })
      expect(toast.error).not.toHaveBeenCalled()
      expect(logger.error).not.toHaveBeenCalled()
    },
  )
})
