// @vitest-environment jsdom
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import {
  __addTestUiLanguage,
  __resetUiLanguages,
  appliedUiLanguage,
  applyUiLanguage,
  i18n,
  type UiLanguage,
} from '@/lib/i18n'
import {
  appSettingsStore,
  type BootHydrateResult,
  hydrateAppSettings,
  resetAllStores,
} from '@/lib/stores'

import { useBootstrap, type SettingsResetOutcome } from './use-bootstrap'

const boot = vi.hoisted(() =>
  vi.fn<(ctx: unknown, options: { osLanguage: string }) => Promise<BootHydrateResult>>(),
)
const reset = vi.hoisted(() =>
  vi.fn<(ctx: unknown, uiLanguage: string) => Promise<BootHydrateResult>>(),
)

vi.mock('./bootstrap', () => ({ runBootstrap: boot }))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resetAppSettings: reset,
}))

beforeEach(() => {
  boot.mockReset()
  reset.mockReset()
  boot.mockResolvedValue({ status: 'config-corrupt', error: 'unreadable row' })
})
afterEach(() => {
  cleanup()
  resetAllStores()
  __resetUiLanguages()
})

async function mountOnRecovery(osLanguage = 'en' as UiLanguage) {
  const hook = renderHook(() => useBootstrap(true, osLanguage))
  await waitFor(() => expect(hook.result.current.phase).toBe('config-corrupt'))
  return hook
}

describe('useBootstrap — boot', () => {
  it('boots with the OS language it is given', async () => {
    boot.mockResolvedValue({ status: 'ok' })
    const { result } = renderHook(() => useBootstrap(true, 'de' as UiLanguage))

    await waitFor(() => expect(result.current.phase).toBe('ready'))

    expect(boot).toHaveBeenCalledExactlyOnceWith(expect.anything(), { osLanguage: 'de' })
  })
})

describe('useBootstrap — resetSettings', () => {
  it('resolves ready and leaves the recovery phase when the defaults read back', async () => {
    reset.mockResolvedValue({ status: 'ok' })
    const { result } = await mountOnRecovery()

    let outcome: SettingsResetOutcome | undefined
    await act(async () => {
      outcome = await result.current.resetSettings()
    })

    expect(outcome).toBe('ready')
    expect(result.current.phase).toBe('ready')
    expect(reset).toHaveBeenCalledOnce()
  })

  it('reseeds with the OS language it was given', async () => {
    reset.mockResolvedValue({ status: 'ok' })
    const { result } = await mountOnRecovery('de' as UiLanguage)

    await act(async () => {
      await result.current.resetSettings()
    })

    expect(reset).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'de')
  })

  it("renders the routed app's first frame after a reset in the stored language", async () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    reset.mockImplementation(() =>
      hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, uiLanguage: 'de' })),
    )
    let firstRoutedFrame: { applied: string; language: string } | undefined
    function Routed() {
      firstRoutedFrame ??= { applied: appliedUiLanguage(), language: i18n.language }
      return null
    }
    let bootstrap: ReturnType<typeof useBootstrap> | undefined
    function Root() {
      bootstrap = useBootstrap(true, 'en' as UiLanguage)
      return bootstrap.phase === 'ready' ? <Routed /> : null
    }
    render(<Root />)
    await waitFor(() => expect(bootstrap?.phase).toBe('config-corrupt'))

    // Outside act, which would hold the phase's render until the whole reset resolved.
    const outcome = bootstrap?.resetSettings()
    await waitFor(() => expect(firstRoutedFrame).toBeDefined())

    expect(firstRoutedFrame).toEqual({ applied: 'de', language: 'de' })
    expect(await outcome).toBe('ready')
  })

  it('keeps the OS language on screen when the reset still reads back unreadable', async () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
    applyUiLanguage('de')
    reset.mockResolvedValue({ status: 'config-corrupt', error: 'still unreadable' })
    const { result } = await mountOnRecovery('de' as UiLanguage)
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('en')

    let outcome: SettingsResetOutcome | undefined
    await act(async () => {
      outcome = await result.current.resetSettings()
    })

    expect(outcome).toBe('still-unreadable')
    expect(appliedUiLanguage()).toBe('de')
  })

  it('resolves still-unreadable and stays on recovery when the defaults fail their parse', async () => {
    reset.mockResolvedValue({ status: 'config-corrupt', error: 'still unreadable' })
    const { result } = await mountOnRecovery()

    let outcome: SettingsResetOutcome | undefined
    await act(async () => {
      outcome = await result.current.resetSettings()
    })

    expect(outcome).toBe('still-unreadable')
    expect(result.current.phase).toBe('config-corrupt')
  })

  it("rejects with the reset's error and leaves the phase as it was", async () => {
    reset.mockRejectedValue(new Error('disk I/O error'))
    const { result } = await mountOnRecovery()

    await act(async () => {
      await expect(result.current.resetSettings()).rejects.toThrow('disk I/O error')
    })

    expect(result.current.phase).toBe('config-corrupt')
  })
})
