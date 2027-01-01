import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetHttpCallKnownSecrets,
  logger,
  redactHeaderValue,
  redactHeaders,
} from '@/lib/diagnostics'

import { appSettingsStore, hydrateAppSettings, rereadAppSettings } from './app-settings'

const VALID_CONFIG = {
  providers: [],
  profiles: [],
  assignments: {},
  defaultProviderId: null,
}

beforeEach(() => appSettingsStore.__reset())
afterEach(() => {
  vi.restoreAllMocks()
  __resetHttpCallKnownSecrets()
})

// A writer's re-read keeps boot's defaults out: a missing row matched no write.
describe('rereadAppSettings', () => {
  async function seeded(): Promise<void> {
    await hydrateAppSettings(async () => ({ ...VALID_CONFIG, defaultProviderId: 'prov-seeded' }))
  }

  it('reports no-row for a missing row, logs it as its own kind and keeps the store', async () => {
    await seeded()
    const errSpy = vi.spyOn(logger, 'error')

    expect(await rereadAppSettings(async () => undefined)).toEqual({ status: 'no-row' })

    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-seeded')
    expect(errSpy).toHaveBeenCalledWith('action_layer.app_settings_reread_failed', {
      error: 'no app_settings row',
    })
    expect(errSpy).not.toHaveBeenCalledWith(
      'bootstrap.app_settings_hydrate_failed',
      expect.anything(),
    )
  })

  it('reports a read throw and a schema failure as unreadable, under its own kind', async () => {
    await seeded()
    const errSpy = vi.spyOn(logger, 'error')

    const threw = await rereadAppSettings(async () => {
      throw new Error('disk I/O error')
    })
    const corrupt = await rereadAppSettings(async () => ({ ...VALID_CONFIG, providers: 'nope' }))

    expect(threw).toEqual({ status: 'unreadable', error: 'disk I/O error' })
    expect(corrupt.status).toBe('unreadable')
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-seeded')
    expect(errSpy.mock.calls.map(([kind]) => kind)).toEqual([
      'action_layer.app_settings_reread_failed',
      'action_layer.app_settings_reread_failed',
    ])
  })

  it('loads a row that parses, as the boot hydrate does', async () => {
    expect(
      await rereadAppSettings(async () => ({ ...VALID_CONFIG, defaultProviderId: 'prov-new' })),
    ).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('prov-new')
  })
})

describe('appSettingsStore.applyDiagnostics', () => {
  it('sets the flags it is given and nothing else', async () => {
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      defaultProviderId: 'prov-seeded',
      diagnostics: { enabled: true, debug_level_enabled: true },
    }))
    const before = appSettingsStore.getAppSettings()

    appSettingsStore.applyDiagnostics({ enabled: false })

    expect(appSettingsStore.getAppSettings()).toEqual({
      ...before,
      diagnostics: { enabled: false, debug_level_enabled: true },
    })
  })
})

describe('hydrateAppSettings', () => {
  it('hydrates a valid row including diagnostics and returns ok', async () => {
    const r = await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      diagnostics: { enabled: true, debug_level_enabled: true },
    }))
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics).toEqual({
      enabled: true,
      debug_level_enabled: true,
    })
  })

  it('absent row → defaults, ok', async () => {
    const r = await hydrateAppSettings(async () => undefined)
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics).toEqual({
      enabled: false,
      debug_level_enabled: false,
    })
  })

  it('config schema failure → config-corrupt (no apply)', async () => {
    const before = appSettingsStore.getAppSettings()
    const r = await hydrateAppSettings(async () => ({ ...VALID_CONFIG, providers: 'nope' }))
    expect(r.status).toBe('config-corrupt')
    expect(appSettingsStore.getAppSettings()).toEqual(before)
  })

  it('read throw → config-corrupt', async () => {
    const r = await hydrateAppSettings(async () => {
      throw new Error('unparseable json column')
    })
    expect(r.status).toBe('config-corrupt')
  })

  it('logs bootstrap.app_settings_hydrate_failed on a read throw', async () => {
    const errSpy = vi.spyOn(logger, 'error')
    await hydrateAppSettings(async () => {
      throw new Error('unparseable json column')
    })
    expect(errSpy).toHaveBeenCalledWith(
      'bootstrap.app_settings_hydrate_failed',
      expect.objectContaining({ error: expect.stringContaining('unparseable json column') }),
    )
  })

  it('logs bootstrap.app_settings_hydrate_failed on a config schema failure', async () => {
    const errSpy = vi.spyOn(logger, 'error')
    await hydrateAppSettings(async () => ({ ...VALID_CONFIG, providers: 'nope' }))
    expect(errSpy).toHaveBeenCalledWith('bootstrap.app_settings_hydrate_failed', expect.any(Object))
  })

  it('logs bootstrap.app_settings_hydrate_failed when only the diagnostics shape is corrupt', async () => {
    const errSpy = vi.spyOn(logger, 'error')
    await hydrateAppSettings(async () => ({ ...VALID_CONFIG, diagnostics: { enabled: 'yes' } }))
    expect(errSpy).toHaveBeenCalledWith('bootstrap.app_settings_hydrate_failed', expect.any(Object))
  })

  it('diagnostics wrong-shape (valid config) → ok, toggles default off', async () => {
    const r = await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      diagnostics: { enabled: 'yes' },
    }))
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics).toEqual({
      enabled: false,
      debug_level_enabled: false,
    })
  })

  it('diagnostics null (legacy/NULL column) → ok, toggles default off', async () => {
    const r = await hydrateAppSettings(async () => ({ ...VALID_CONFIG, diagnostics: null }))
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics).toEqual({
      enabled: false,
      debug_level_enabled: false,
    })
  })

  it('getAppSettings reflects hydrated config', async () => {
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      defaultProviderId: 'p1',
      diagnostics: { enabled: false, debug_level_enabled: false },
    }))
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('p1')
  })
})

describe('hydrateAppSettings: the lore cap', () => {
  const hydrateWith = (row: Record<string, unknown>) =>
    hydrateAppSettings(async () => ({ ...VALID_CONFIG, ...row }))
  const storedCap = () => appSettingsStore.getAppSettings().closeLoreCreateCap

  it("holds the row's cap", async () => {
    expect(await hydrateWith({ closeLoreCreateCap: 7 })).toEqual({ status: 'ok' })
    expect(storedCap()).toBe(7)
  })

  it('goes back to 3 with no row', async () => {
    await hydrateWith({ closeLoreCreateCap: 7 })

    expect(await hydrateAppSettings(async () => undefined)).toEqual({ status: 'ok' })

    expect(storedCap()).toBe(3)
  })

  it('reads a row holding 25 as config-corrupt and applies none of it', async () => {
    await hydrateWith({ closeLoreCreateCap: 7 })
    const before = appSettingsStore.getAppSettings()

    const result = await hydrateWith({ closeLoreCreateCap: 25, defaultProviderId: 'prov-new' })

    expect(result.status).toBe('config-corrupt')
    expect(appSettingsStore.getAppSettings()).toEqual(before)
    expect(storedCap()).toBe(7)
  })
})

describe('hydrateAppSettings: the redaction set', () => {
  function providerWith(apiKey: string, customHeaders?: Record<string, string>) {
    return {
      id: 'prov-1',
      type: 'openai-compatible' as const,
      displayName: 'Local',
      apiKey,
      endpoint: 'http://x/v1',
      favoriteModelIds: [],
      ...(customHeaders !== undefined ? { customHeaders } : {}),
    }
  }

  it('keeps a key a later hydrate no longer holds: K1, then K2 in its place', async () => {
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      providers: [providerWith('sk-hydrate-key-one')],
    }))
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      providers: [providerWith('sk-hydrate-key-two')],
    }))

    expect(appSettingsStore.getAppSettings().providers[0].apiKey).toBe('sk-hydrate-key-two')
    expect(redactHeaderValue('Bearer sk-hydrate-key-one')).toBe('***')
    expect(redactHeaderValue('Bearer sk-hydrate-key-two')).toBe('***')
  })

  it("registers a stored provider's custom header names and long values", async () => {
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      providers: [
        providerWith('sk-hydrate-key-one', {
          'X-Proxy-Auth': 'on',
          'X-Proxy-Token': 'proxy-token-0123456789',
        }),
      ],
    }))

    expect(redactHeaders({ 'x-proxy-auth': 'on' })).toEqual({ 'x-proxy-auth': '***' })
    expect(redactHeaderValue('proxy-token-0123456789')).toBe('***')
  })

  it('drops no key when a later read finds no row', async () => {
    await hydrateAppSettings(async () => ({
      ...VALID_CONFIG,
      providers: [providerWith('sk-hydrate-key-one')],
    }))
    await hydrateAppSettings(async () => undefined)

    expect(redactHeaderValue('Bearer sk-hydrate-key-one')).toBe('***')
  })
})
