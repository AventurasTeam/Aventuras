import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppSettingsStaleStoreError } from '@/lib/actions'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { toastStore, type ToastItem } from '@/lib/toast'

import { runImmediateWrite, type ImmediateWriteKind } from './immediate-write'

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

  it("redacts a provider's key out of the logged failure", async () => {
    registerProviderSecrets({ apiKey: 'AIzaSecretKey123' })
    await runImmediateWrite('refresh-catalog', async () => {
      throw new Error(
        'request to https://generativelanguage.googleapis.com/v1beta/models?key=AIzaSecretKey123 failed',
      )
    })
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'refresh-catalog',
      error: 'request to https://generativelanguage.googleapis.com/v1beta/models?key=*** failed',
    })
  })

  const FAILURE_COPY: [ImmediateWriteKind, string][] = [
    ['add-provider', "Couldn't add the provider."],
    ['set-default-provider', "Couldn't set the default provider."],
    ['clear-model-cache', "Couldn't clear the model cache."],
    ['refresh-catalog', "Couldn't refresh the model list."],
  ]

  it.each(FAILURE_COPY)('shows the %s failure copy', async (kind, copy) => {
    await runImmediateWrite(kind, async () => {
      throw new Error('boom')
    })
    expect(shown()).toEqual([{ severity: 'error', message: copy }])
  })

  it('resolves failed when the write throws before returning a promise', async () => {
    const result = await runImmediateWrite('add-provider', () => {
      throw new Error('bad input')
    })
    expect(result.status).toBe('failed')
    expect(shown()).toEqual([{ severity: 'error', message: "Couldn't add the provider." }])
  })

  it('logs a thrown non-Error by its string, and only the kind without a detail', async () => {
    const result = await runImmediateWrite('refresh-catalog', () => Promise.reject('offline'))
    expect(result).toEqual({ status: 'failed', error: 'offline' })
    expect(logger.error).toHaveBeenCalledWith('action_layer.app_settings_write_failed', {
      kind: 'refresh-catalog',
      error: 'offline',
    })
  })
})
