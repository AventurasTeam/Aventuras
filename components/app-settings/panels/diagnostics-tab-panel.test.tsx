// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DiagnosticsSettingsPanelProps } from '@/components/compounds/diagnostics-settings-panel'
import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import { t } from '@/lib/i18n'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { DiagnosticsTabPanel } from './diagnostics-tab-panel'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

// The unit project can't load the panel's or the button's chrome; the stubs show what the tab passes.
vi.mock('@/components/compounds/diagnostics-settings-panel', () => ({
  DiagnosticsSettingsPanel: (props: DiagnosticsSettingsPanelProps) => (
    <div
      data-testid="panel"
      data-enabled={String(props.enabled)}
      data-forced-on={String(props.forcedOn)}
      data-debug-enabled={String(props.debugEnabled)}
    />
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

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetAllStores()
})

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
})
