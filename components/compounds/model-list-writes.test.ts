// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppSettingsStaleStoreError } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction, type ProviderInstance } from '@/lib/db'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { hydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { useModelListWrites } from './model-list-writes'

const writers = vi.hoisted(() => ({
  addFavoriteModel: vi.fn(),
  removeFavoriteModel: vi.fn(),
  addCustomModelId: vi.fn(),
  refreshProviderCatalog: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writers,
}))
vi.mock('@/lib/toast', () => ({ toast: { warning: vi.fn(), error: vi.fn() } }))

const STALE = "Saved, but the app's copy is stale. Restart the app to see it."
const FAILED = "Couldn't update the provider's model list."
const REFRESH_FAILED = "Couldn't refresh the provider's model list."
const CTX = expect.objectContaining({ db, runInTransaction })

const PROVIDER: ProviderInstance = {
  id: 'prov-a',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: ['fav-1'],
  cachedAt: 1,
  cachedModels: [{ id: 'listed-1', listed: true }],
  customModelIds: ['custom-1'],
}

function writes() {
  return renderHook(() => useModelListWrites()).result.current
}

beforeEach(async () => {
  resetAllStores()
  for (const writer of Object.values(writers)) {
    writer.mockReset()
    writer.mockResolvedValue(undefined)
  }
  vi.mocked(toast.warning).mockClear()
  vi.mocked(toast.error).mockClear()
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
  vi.spyOn(logger, 'error').mockImplementation(() => {})
  const seeded = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROVIDER],
  }))
  if (seeded.status !== 'ok') throw new Error(`App settings seed rejected: ${seeded.error}`)
})

afterEach(() => {
  cleanup()
  __resetHttpCallKnownSecrets()
  vi.restoreAllMocks()
})

describe('useModelListWrites', () => {
  it('adds a favourite when asked to turn it on, and nothing else', () => {
    writes().toggleFavorite({ providerId: 'prov-a', modelId: 'listed-1' }, true)
    expect(writers.addFavoriteModel).toHaveBeenCalledTimes(1)
    expect(writers.addFavoriteModel).toHaveBeenCalledWith('prov-a', 'listed-1', CTX)
    expect(writers.removeFavoriteModel).not.toHaveBeenCalled()
  })

  it('removes a favourite when asked to turn it off, and nothing else', () => {
    writes().toggleFavorite({ providerId: 'prov-a', modelId: 'fav-1' }, false)
    expect(writers.removeFavoriteModel).toHaveBeenCalledTimes(1)
    expect(writers.removeFavoriteModel).toHaveBeenCalledWith('prov-a', 'fav-1', CTX)
    expect(writers.addFavoriteModel).not.toHaveBeenCalled()
  })

  it('adds a custom id the provider does not list yet', () => {
    writes().addCustom({ providerId: 'prov-a', modelId: 'new-1' })
    expect(writers.addCustomModelId).toHaveBeenCalledTimes(1)
    expect(writers.addCustomModelId).toHaveBeenCalledWith('prov-a', 'new-1', CTX)
  })

  it.each(['listed-1', 'custom-1'])(
    'writes nothing for %s, which the provider already lists',
    (id) => {
      writes().addCustom({ providerId: 'prov-a', modelId: id })
      expect(writers.addCustomModelId).not.toHaveBeenCalled()
    },
  )

  it('writes nothing for a provider the store no longer holds', () => {
    const current = writes()
    current.toggleFavorite({ providerId: 'prov-gone', modelId: 'm-1' }, true)
    current.addCustom({ providerId: 'prov-gone', modelId: 'm-1' })
    expect(writers.addFavoriteModel).not.toHaveBeenCalled()
    expect(writers.addCustomModelId).not.toHaveBeenCalled()
  })

  it('warns, and never reports a failure, when the write landed and the store went stale', async () => {
    writers.addFavoriteModel.mockRejectedValue(new AppSettingsStaleStoreError())
    writes().toggleFavorite({ providerId: 'prov-a', modelId: 'listed-1' }, true)
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(STALE))
    expect(logger.warn).toHaveBeenCalledWith('action_layer.app_settings_write_stale', {
      kind: 'toggle-favorite',
      providerId: 'prov-a',
      modelId: 'listed-1',
    })
    expect(toast.error).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('logs and toasts a write that failed', async () => {
    writers.addCustomModelId.mockRejectedValue(new Error('disk full'))
    writes().addCustom({ providerId: 'prov-a', modelId: 'new-1' })
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED))
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'add-custom-model',
      providerId: 'prov-a',
      modelId: 'new-1',
      error: 'disk full',
    })
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('redacts a registered provider key from the logged error', async () => {
    registerProviderSecrets({ apiKey: 'sk-story-secret-0123456789' })
    writers.addCustomModelId.mockRejectedValue(new Error('401 for key sk-story-secret-0123456789'))
    writes().addCustom({ providerId: 'prov-a', modelId: 'new-1' })
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED))
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'add-custom-model',
      providerId: 'prov-a',
      modelId: 'new-1',
      error: '401 for key ***',
    })
  })
})

// provider-model-picker.md → Sections + rows: the form's `↻` runs the card's refresh, by id.
describe('useModelListWrites — refreshProvider', () => {
  it("refreshes the stored provider's catalog and shows nothing when it lands", async () => {
    writers.refreshProviderCatalog.mockResolvedValue({ ok: true, count: 3 })
    await writes().refreshProvider('prov-a')
    expect(writers.refreshProviderCatalog).toHaveBeenCalledTimes(1)
    expect(writers.refreshProviderCatalog).toHaveBeenCalledWith('prov-a', CTX)
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('shows nothing for a refresh a newer state superseded', async () => {
    writers.refreshProviderCatalog.mockResolvedValue({ ok: false, kind: 'superseded' })
    await writes().refreshProvider('prov-a')
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it.each([
    [
      'auth',
      { kind: 'auth', status: 401 },
      'Refresh failed: the provider refused the key. The cached list is kept.',
    ],
    [
      'http',
      { kind: 'http', status: 503 },
      'Refresh failed: the provider answered with an error (HTTP 503). The cached list is kept.',
    ],
    [
      'network',
      { kind: 'network' },
      "Refresh failed: couldn't reach the provider. The cached list is kept.",
    ],
    [
      'timeout',
      { kind: 'timeout' },
      "Refresh failed: the provider didn't answer in time. The cached list is kept.",
    ],
  ])("toasts a failure of kind %s in the provider card's words", async (_kind, failure, copy) => {
    writers.refreshProviderCatalog.mockResolvedValue({ ok: false, ...failure })
    await writes().refreshProvider('prov-a')
    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith(copy)
    expect(toast.warning).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('warns, and never reports a failure, when the refresh landed and the store went stale', async () => {
    writers.refreshProviderCatalog.mockRejectedValue(new AppSettingsStaleStoreError())
    await writes().refreshProvider('prov-a')
    expect(toast.warning).toHaveBeenCalledWith(STALE)
    expect(logger.warn).toHaveBeenCalledWith('action_layer.app_settings_write_stale', {
      kind: 'refresh-catalog',
      providerId: 'prov-a',
    })
    expect(toast.error).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('logs and toasts a refresh that threw, and still settles', async () => {
    writers.refreshProviderCatalog.mockRejectedValue(new Error('disk full'))
    await expect(writes().refreshProvider('prov-a')).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'refresh-catalog',
      providerId: 'prov-a',
      error: 'disk full',
    })
    expect(toast.error).toHaveBeenCalledWith(REFRESH_FAILED)
    expect(toast.warning).not.toHaveBeenCalled()
  })
})
