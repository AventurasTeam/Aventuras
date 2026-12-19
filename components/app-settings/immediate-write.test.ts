import { afterEach, assertType, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  ProfileNameTakenError,
  type CatalogRefreshResult,
} from '@/lib/actions'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { toastStore, type ToastItem } from '@/lib/toast'

import {
  runImmediateWrite,
  type ImmediateWriteDetail,
  type ImmediateWriteKind,
} from './immediate-write'

const STALE = "Saved, but the app's copy is stale. Restart the app to see it."

let toasts: ToastItem[] = []

const shown = () => toasts.map(({ severity, message }) => ({ severity, message }))

beforeEach(() => {
  toastStore.__reset()
  toasts = []
  toastStore.subscribe((next) => {
    toasts = next
  })
  vi.spyOn(logger, 'debug').mockImplementation(() => {})
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
  vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  __resetHttpCallKnownSecrets()
})

// Pinned at typecheck: an unused @ts-expect-error fails `tsc`.
describe('ImmediateWriteDetail', () => {
  it('makes a provider write name its provider, and a profile write name none', () => {
    assertType<ImmediateWriteDetail<void, 'clear-model-cache'>>({ providerId: 'prov_a' })
    // @ts-expect-error — a provider write's log would not say which provider it wrote.
    assertType<ImmediateWriteDetail<void, 'clear-model-cache'>>({})
    assertType<ImmediateWriteDetail<void, 'delete-profile'>>({ profileId: 'prof_a' })
    assertType<ImmediateWriteDetail<void, 'reset-profiles'>>({})
    // @ts-expect-error — a profile write touches no provider.
    assertType<ImmediateWriteDetail<void, 'delete-profile'>>({ providerId: 'prov_a' })
  })

  it('takes failure copy only from a write that toasts its failure', () => {
    assertType<ImmediateWriteDetail<void, 'create-profile'>>({ failureCopy: () => null })
    assertType<ImmediateWriteDetail<void, 'reset-profiles'>>({ toastFailure: false })
    assertType<ImmediateWriteDetail<void, 'set-window'>>({
      providerId: 'prov_a',
      toastFailure: true,
      failureCopy: () => undefined,
    })
    // @ts-expect-error — a write that toasts no failure would never show the copy.
    assertType<ImmediateWriteDetail<void, 'reset-profiles'>>({
      toastFailure: false,
      failureCopy: () => null,
    })
  })
})

describe('runImmediateWrite', () => {
  it('returns the value of a write that lands, toasts nothing and logs it once', async () => {
    const result = await runImmediateWrite('add-provider', async () => 'prov_new', {
      providerId: 'prov_new',
    })
    expect(result).toEqual({ status: 'ok', value: 'prov_new' })
    expect(shown()).toEqual([])
    expect(logger.debug).toHaveBeenCalledTimes(1)
    expect(logger.debug).toHaveBeenCalledWith('action_layer.app_settings_write', {
      kind: 'add-provider',
      providerId: 'prov_new',
    })
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  // A refresh can resolve having written nothing; without its outcome the log reads as a write.
  it.each([
    [{ ok: true, count: 3 }, 'ok'],
    [{ ok: false, kind: 'auth', status: 401 }, 'auth'],
    [{ ok: false, kind: 'superseded' }, 'superseded'],
  ] as [CatalogRefreshResult, string][])(
    'logs a resolved write with the outcome its caller names: %j',
    async (value, named) => {
      const result = await runImmediateWrite('refresh-catalog', async () => value, {
        providerId: 'prov_a',
        outcomeOf: (resolved) => (resolved.ok ? 'ok' : resolved.kind),
      })
      expect(result).toEqual({ status: 'ok', value })
      expect(logger.debug).toHaveBeenCalledTimes(1)
      expect(logger.debug).toHaveBeenCalledWith('action_layer.app_settings_write', {
        kind: 'refresh-catalog',
        providerId: 'prov_a',
        outcome: named,
      })
    },
  )

  it('reports a landed write whose re-read failed as stale, never as a failure', async () => {
    const result = await runImmediateWrite(
      'set-default-provider',
      async () => {
        throw new AppSettingsStaleStoreError()
      },
      { providerId: 'prov_b' },
    )
    expect(result).toEqual({ status: 'stale' })
    expect(shown()).toEqual([{ severity: 'warning', message: STALE }])
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith('action_layer.app_settings_write_stale', {
      kind: 'set-default-provider',
      providerId: 'prov_b',
    })
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.debug).not.toHaveBeenCalled()
  })

  it('reports any other throw as failed with the failure toast, logged once', async () => {
    const error = new Error('disk full')
    const result = await runImmediateWrite(
      'clear-model-cache',
      async () => {
        throw error
      },
      { providerId: 'prov_a' },
    )
    expect(result).toEqual({ status: 'failed', error })
    expect(shown()).toEqual([{ severity: 'error', message: "Couldn't clear the model cache." }])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'clear-model-cache',
      providerId: 'prov_a',
      error: 'disk full',
    })
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it.each<[string, () => Error, string]>([
    [
      'a taken name',
      () => new ProfileNameTakenError(['Scout']),
      'Another profile has the name "Scout"',
    ],
    [
      'a stale view',
      () => new AppSettingsStaleViewError('the confirmed live agents'),
      'App settings changed since the store was read: the confirmed live agents',
    ],
    [
      'a stale reference',
      () => new AppSettingsStaleReferenceError({ profileIds: ['prof_a'] }),
      'App settings no longer hold profile prof_a',
    ],
  ])(
    'logs a write refused for %s as a warning, with the failure toast',
    async (_label, refusal, message) => {
      const error = refusal()
      const result = await runImmediateWrite(
        'delete-profile',
        async () => {
          throw error
        },
        { profileId: 'prof_a' },
      )
      expect(result).toEqual({ status: 'failed', error })
      expect(shown()).toEqual([{ severity: 'error', message: "Couldn't delete the profile." }])
      expect(vi.mocked(logger.warn).mock.calls).toStrictEqual([
        [
          'action_layer.app_settings_write_refused',
          { kind: 'delete-profile', profileId: 'prof_a', error: message },
        ],
      ])
      expect(logger.error).not.toHaveBeenCalled()
    },
  )

  it.each<[string, () => Error, string]>([
    [
      'a taken name',
      () => new ProfileNameTakenError(['Scout'], { storeReloaded: false }),
      'Another profile has the name "Scout"',
    ],
    [
      'a stale view',
      () => new AppSettingsStaleViewError('the default provider', { storeReloaded: false }),
      'App settings changed since the store was read: the default provider',
    ],
    [
      'a stale reference',
      () =>
        new AppSettingsStaleReferenceError({ profileIds: ['prof_a'] }, { storeReloaded: false }),
      'App settings no longer hold profile prof_a',
    ],
  ])(
    'logs a refusal for %s whose re-read failed as a failure',
    async (_label, refusal, message) => {
      const error = refusal()
      const result = await runImmediateWrite(
        'reset-profiles',
        async () => {
          throw error
        },
        {},
      )
      expect(result).toEqual({ status: 'failed', error })
      expect(shown()).toEqual([{ severity: 'error', message: "Couldn't reset the profiles." }])
      expect(vi.mocked(logger.error).mock.calls).toStrictEqual([
        ['action_layer.app_settings_write_failed', { kind: 'reset-profiles', error: message }],
      ])
      expect(logger.warn).not.toHaveBeenCalled()
    },
  )

  it("redacts a provider's key out of a logged refusal", async () => {
    registerProviderSecrets({ apiKey: 'sk-refusedSecret456' })
    await runImmediateWrite(
      'set-default-provider',
      async () => {
        throw new AppSettingsStaleViewError('key sk-refusedSecret456')
      },
      { providerId: 'prov_a' },
    )
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_write_refused', {
      kind: 'set-default-provider',
      providerId: 'prov_a',
      error: 'App settings changed since the store was read: key ***',
    })
  })

  it.each([
    ['lands', 'debug', 'action_layer.app_settings_write', async () => undefined, {}],
    [
      'leaves the store stale',
      'warn',
      'action_layer.app_settings_write_stale',
      async () => {
        throw new AppSettingsStaleStoreError()
      },
      {},
    ],
    [
      'fails',
      'error',
      'action_layer.app_settings_write_failed',
      async () => {
        throw new Error('disk full')
      },
      { error: 'disk full' },
    ],
    [
      'is refused',
      'warn',
      'action_layer.app_settings_write_refused',
      async () => {
        throw new AppSettingsStaleReferenceError({ providerIds: ['prov_a'] })
      },
      { error: 'App settings no longer hold provider prov_a' },
    ],
  ] as [string, 'debug' | 'warn' | 'error', string, () => Promise<void>, object][])(
    'logs the model and the step of a per-model write that %s',
    async (_label, level, kind, write, extra) => {
      await runImmediateWrite('add-custom-model', write, {
        providerId: 'prov_a',
        modelId: 'org/model:v1',
        step: 'override',
      })
      expect(logger[level]).toHaveBeenCalledExactlyOnceWith(kind, {
        kind: 'add-custom-model',
        providerId: 'prov_a',
        modelId: 'org/model:v1',
        step: 'override',
        ...extra,
      })
    },
  )

  it('logs a per-model write with no step as its model alone', async () => {
    await runImmediateWrite(
      'toggle-favorite',
      async () => {
        throw new Error('disk full')
      },
      { providerId: 'prov_a', modelId: 'm-1' },
    )
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_write_failed', {
      kind: 'toggle-favorite',
      providerId: 'prov_a',
      modelId: 'm-1',
      error: 'disk full',
    })
    expect(shown()).toEqual([{ severity: 'error', message: "Couldn't update the favorites." }])
  })

  it("redacts a provider's key out of the logged failure", async () => {
    registerProviderSecrets({ apiKey: 'AIzaSecretKey123' })
    await runImmediateWrite(
      'refresh-catalog',
      async () => {
        throw new Error(
          'request to https://generativelanguage.googleapis.com/v1beta/models?key=AIzaSecretKey123 failed',
        )
      },
      { providerId: 'prov_g' },
    )
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'refresh-catalog',
      providerId: 'prov_g',
      error: 'request to https://generativelanguage.googleapis.com/v1beta/models?key=*** failed',
    })
  })

  const FAILURE_COPY: [ImmediateWriteKind, string][] = [
    ['add-provider', "Couldn't add the provider."],
    ['set-default-provider', "Couldn't set the default provider."],
    ['clear-model-cache', "Couldn't clear the model cache."],
    ['refresh-catalog', "Couldn't refresh the model list."],
    ['toggle-favorite', "Couldn't update the favorites."],
    ['set-capability', "Couldn't change the model's capability."],
    ['set-window', "Couldn't save the context window."],
    ['clear-detected-window', "Couldn't clear the detected context window."],
    ['add-custom-model', "Couldn't add the model id."],
    ['remove-custom-model', "Couldn't remove the model id."],
    ['delete-provider', "Couldn't delete the provider."],
    ['set-matryoshka', "Couldn't save the Matryoshka settings."],
    ['set-input-window', "Couldn't save the input window."],
    ['create-profile', "Couldn't create the profile."],
    ['duplicate-profile', "Couldn't duplicate the profile."],
    ['delete-profile', "Couldn't delete the profile."],
    ['reset-profiles', "Couldn't reset the profiles."],
  ]

  it.each(FAILURE_COPY)('shows the %s failure copy', async (kind, copy) => {
    await runImmediateWrite(
      kind,
      async () => {
        throw new Error('boom')
      },
      { providerId: 'prov_a' },
    )
    expect(shown()).toEqual([{ severity: 'error', message: copy }])
  })

  it('toasts no failure for a caller that shows its own, and still logs it', async () => {
    const error = new Error('disk full')
    const result = await runImmediateWrite(
      'set-window',
      async () => {
        throw error
      },
      { providerId: 'prov_a', toastFailure: false },
    )
    expect(result).toEqual({ status: 'failed', error })
    expect(shown()).toEqual([])
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_write_failed', {
      kind: 'set-window',
      providerId: 'prov_a',
      error: 'disk full',
    })
  })

  it.each<[string, string | null, { severity: string; message: string }[]]>([
    [
      'the copy a caller picks for the error',
      'Another profile has that name.',
      [{ severity: 'error', message: 'Another profile has that name.' }],
    ],
    ['no failure when the caller picks none', null, []],
  ])('toasts %s, and still logs it', async (_label, picked, toasted) => {
    const error = new Error('name taken')
    const failureCopy = vi.fn((_error: unknown) => picked)
    const result = await runImmediateWrite(
      'duplicate-profile',
      async () => {
        throw error
      },
      { profileId: 'prof_a', failureCopy },
    )
    expect(result).toEqual({ status: 'failed', error })
    expect(failureCopy).toHaveBeenCalledExactlyOnceWith(error)
    expect(shown()).toEqual(toasted)
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_write_failed', {
      kind: 'duplicate-profile',
      profileId: 'prof_a',
      error: 'name taken',
    })
  })

  it("falls back to the kind's copy for an error the caller picks undefined for", async () => {
    await runImmediateWrite(
      'create-profile',
      async () => {
        throw new Error('disk full')
      },
      { failureCopy: () => undefined },
    )
    expect(shown()).toEqual([{ severity: 'error', message: "Couldn't create the profile." }])
  })

  it('still toasts a stale store for a caller that shows its own failures', async () => {
    const result = await runImmediateWrite(
      'clear-detected-window',
      async () => {
        throw new AppSettingsStaleStoreError()
      },
      { providerId: 'prov_a', toastFailure: false },
    )
    expect(result).toEqual({ status: 'stale' })
    expect(shown()).toEqual([{ severity: 'warning', message: STALE }])
  })

  it('resolves failed when the write throws before returning a promise', async () => {
    const result = await runImmediateWrite(
      'add-provider',
      () => {
        throw new Error('bad input')
      },
      { providerId: 'prov_new' },
    )
    expect(result.status).toBe('failed')
    expect(shown()).toEqual([{ severity: 'error', message: "Couldn't add the provider." }])
  })

  it('logs a thrown non-Error by its string', async () => {
    const result = await runImmediateWrite('refresh-catalog', () => Promise.reject('offline'), {
      providerId: 'prov_a',
    })
    expect(result).toEqual({ status: 'failed', error: 'offline' })
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'refresh-catalog',
      providerId: 'prov_a',
      error: 'offline',
    })
  })

  it('logs a profile write by its profile, with no provider', async () => {
    const result = await runImmediateWrite('duplicate-profile', async () => 'prof_copy', {
      profileId: 'prof_a',
    })
    expect(result).toEqual({ status: 'ok', value: 'prof_copy' })
    expect(vi.mocked(logger.debug).mock.calls).toStrictEqual([
      ['action_layer.app_settings_write', { kind: 'duplicate-profile', profileId: 'prof_a' }],
    ])
  })

  it('logs a write that names neither a provider nor a profile by its kind alone', async () => {
    await runImmediateWrite('create-profile', async () => 'prof_new', {})
    expect(vi.mocked(logger.debug).mock.calls).toStrictEqual([
      ['action_layer.app_settings_write', { kind: 'create-profile' }],
    ])
  })

  it('reports a profile write whose re-read failed as landed, never as a failure', async () => {
    const result = await runImmediateWrite(
      'delete-profile',
      async () => {
        throw new AppSettingsStaleStoreError()
      },
      { profileId: 'prof_a', toastFailure: false },
    )
    expect(result).toEqual({ status: 'stale' })
    expect(shown()).toEqual([{ severity: 'warning', message: STALE }])
    expect(vi.mocked(logger.warn).mock.calls).toStrictEqual([
      ['action_layer.app_settings_write_stale', { kind: 'delete-profile', profileId: 'prof_a' }],
    ])
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('logs a failed reset by its kind alone, and leaves the failure to its dialog', async () => {
    const result = await runImmediateWrite(
      'reset-profiles',
      async () => {
        throw new Error('disk full')
      },
      { toastFailure: false },
    )
    expect(result.status).toBe('failed')
    expect(shown()).toEqual([])
    expect(vi.mocked(logger.error).mock.calls).toStrictEqual([
      ['action_layer.app_settings_write_failed', { kind: 'reset-profiles', error: 'disk full' }],
    ])
  })
})
