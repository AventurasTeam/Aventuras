// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Linking } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AboutSettingsPanelProps } from '@/components/compounds/about-settings-panel'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import type { NativeApi } from '@/types/native'

import { AboutTabPanel } from './about-tab-panel'

const platform = vi.hoisted(() => ({ OS: 'web', constants: {} as { Release?: string } }))
const constants = vi.hoisted(() => ({
  expoConfig: { version: '9.9.9' } as { version?: string } | null,
}))

// The unit project resolves react-native to RN Web; the Android branch needs OS switched.
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Platform: platform,
}))
vi.mock('expo-constants', () => ({ default: constants }))
// The unit project can't load the panel's chrome; the stub shows the props the tab passes.
vi.mock('@/components/compounds/about-settings-panel', () => ({
  AboutSettingsPanel: (props: AboutSettingsPanelProps) => (
    <div
      data-testid="panel"
      data-version={props.version}
      data-os-name={props.osName}
      data-os-version={String(props.osVersion)}
    >
      <button type="button" onClick={() => props.onOpenUrl('https://example.test/page')}>
        open
      </button>
    </div>
  ),
}))

const OPENED = 'https://example.test/page'

function setDesktop(platformName: NodeJS.Platform, osVersion: string): void {
  window.native = { platform: platformName, osVersion } as NativeApi
}

function panelProp(name: 'version' | 'os-name' | 'os-version'): string | null {
  return screen.getByTestId('panel').getAttribute(`data-${name}`)
}

beforeEach(() => {
  vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  platform.OS = 'web'
  platform.constants = {}
  constants.expoConfig = { version: '9.9.9' }
  delete window.native
})

describe('AboutTabPanel', () => {
  it("shows the app config's version", () => {
    render(<AboutTabPanel />)
    expect(panelProp('version')).toBe('9.9.9')
  })

  it('says the version is unknown when the app config carries none', () => {
    constants.expoConfig = null
    render(<AboutTabPanel />)
    expect(panelProp('version')).toBe(t('settings:about.versionUnknown'))
  })

  it.each(['linux', 'win32', 'darwin'] as const)(
    'names %s desktop and passes the version the bridge reads',
    (name) => {
      setDesktop(name, '6.8.0')
      render(<AboutTabPanel />)
      expect(panelProp('os-name')).toBe(t(`settings:about.osName.${name}`))
      expect(panelProp('os-version')).toBe('6.8.0')
    },
  )

  it('shows a desktop platform the app has no name for as Node reports it', () => {
    setDesktop('freebsd', '14.1')
    render(<AboutTabPanel />)
    expect(panelProp('os-name')).toBe('freebsd')
    expect(panelProp('os-version')).toBe('14.1')
  })

  it('names Android with its release', () => {
    platform.OS = 'android'
    platform.constants = { Release: '15' }
    render(<AboutTabPanel />)
    expect(panelProp('os-name')).toBe(t('settings:about.osName.android'))
    expect(panelProp('os-version')).toBe('15')
  })

  it('names a browser, with no version', () => {
    render(<AboutTabPanel />)
    expect(panelProp('os-name')).toBe(t('settings:about.osName.web'))
    expect(panelProp('os-version')).toBe('null')
  })

  it('opens a link through Linking', () => {
    const open = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    render(<AboutTabPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'open' }))
    expect(open).toHaveBeenCalledExactlyOnceWith(OPENED)
  })

  it('logs a link the OS refuses to open', async () => {
    vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'))
    render(<AboutTabPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'open' }))
    await waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith('app.about_link_open_failed', {
        url: OPENED,
        error: 'no handler',
      }),
    )
  })
})
