// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DiagnosticsSettingsPanelProps } from '@/components/compounds/diagnostics-settings-panel'
import { AppSettingsStaleStoreError } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { DiagnosticsTabPanel } from './diagnostics-tab-panel'

const writes = vi.hoisted(() => ({
  setDiagnosticsEnabled: vi.fn(),
  setDebugLevelEnabled: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writes,
}))
vi.mock('@/lib/toast', () => ({ toast: { error: vi.fn(), warning: vi.fn() } }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

// The unit project can't load the panel's or button's chrome; stubs show what the tab passes and
// fire each switch.
vi.mock('@/components/compounds/diagnostics-settings-panel', () => ({
  DiagnosticsSettingsPanel: (props: DiagnosticsSettingsPanelProps) => (
    <div
      data-testid="panel"
      data-enabled={String(props.enabled)}
      data-forced-on={String(props.forcedOn)}
      data-debug-enabled={String(props.debugEnabled)}
    >
      <span role="switch" aria-checked={props.enabled} onClick={() => props.onToggleEnabled(false)}>
        enabled
      </span>
      <span
        role="switch"
        aria-checked={props.debugEnabled}
        onClick={() => props.onToggleDebug(false)}
      >
        debug
      </span>
    </div>
  ),
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children?: ReactNode }) => <button type="button">{children}</button>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))

async function seedStored(enabled: boolean) {
  expect(
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled, debug_level_enabled: true },
    })),
  ).toEqual({ status: 'ok' })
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetAllStores()
})

const SWITCHES = [
  ['enabled', 'setDiagnosticsEnabled', 'enabled'],
  ['debug', 'setDebugLevelEnabled', 'debug_level_enabled'],
] as const

describe('DiagnosticsTabPanel', () => {
  it('in a dev build passes the stored flag off with forcedOn, and shows Dev routes', async () => {
    vi.stubGlobal('__DEV__', true)
    await seedStored(false)
    render(<DiagnosticsTabPanel />)
    const panel = screen.getByTestId('panel')
    expect(panel.getAttribute('data-enabled')).toBe('false')
    expect(panel.getAttribute('data-forced-on')).toBe('true')
    expect(panel.getAttribute('data-debug-enabled')).toBe('true')
    expect(
      screen.queryByRole('button', { name: t('settings:diagnostics.devRoutes') }),
    ).not.toBeNull()
  })

  it('outside a dev build passes the stored flag unforced, with no Dev routes', async () => {
    vi.stubGlobal('__DEV__', false)
    await seedStored(true)
    render(<DiagnosticsTabPanel />)
    const panel = screen.getByTestId('panel')
    expect(panel.getAttribute('data-enabled')).toBe('true')
    expect(panel.getAttribute('data-forced-on')).toBe('false')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('writes each switch through its setter on the app database', async () => {
    vi.stubGlobal('__DEV__', false)
    await seedStored(true)
    render(<DiagnosticsTabPanel />)
    fireEvent.click(screen.getByRole('switch', { name: 'enabled' }))
    fireEvent.click(screen.getByRole('switch', { name: 'debug' }))
    await act(async () => {})
    const ctx = { db, runInTransaction }
    expect(writes.setDiagnosticsEnabled).toHaveBeenCalledExactlyOnceWith(false, ctx)
    expect(writes.setDebugLevelEnabled).toHaveBeenCalledExactlyOnceWith(false, ctx)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it.each(SWITCHES)(
    'logs a failed %s write with its key and value, and toasts',
    async (name, setter, key) => {
      vi.stubGlobal('__DEV__', false)
      writes[setter].mockRejectedValue(new Error('database is locked'))
      await seedStored(true)
      render(<DiagnosticsTabPanel />)
      fireEvent.click(screen.getByRole('switch', { name }))
      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
      expect(toast.error).toHaveBeenCalledWith(t('settings:diagnostics.writeFailed'))
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        'action_layer.diagnostics_write_failed',
        {
          key,
          value: false,
          error: 'database is locked',
        },
      )
      expect(toast.warning).not.toHaveBeenCalled()
    },
  )

  // The write landed (C2), so the tab says it saved, never that it failed.
  it.each(SWITCHES)(
    'shows the stale warning when the %s write lands but the store is not re-read',
    async (name, setter, key) => {
      vi.stubGlobal('__DEV__', false)
      writes[setter].mockRejectedValue(new AppSettingsStaleStoreError())
      await seedStored(true)
      render(<DiagnosticsTabPanel />)
      fireEvent.click(screen.getByRole('switch', { name }))
      await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1))
      expect(toast.warning).toHaveBeenCalledWith(t('settings:save.stale'))
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith('action_layer.diagnostics_write_stale', {
        key,
        value: false,
      })
      expect(toast.error).not.toHaveBeenCalled()
      expect(logger.error).not.toHaveBeenCalled()
    },
  )
})
