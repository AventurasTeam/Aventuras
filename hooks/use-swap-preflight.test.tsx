// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  buildStorySettings,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import type { InstalledModelInfo } from '@/lib/embedder'
import type { SwapPreflight } from '@/lib/embedder-swap'
import { appSettingsStore, hydrateAppSettings, installedModelsStore } from '@/lib/stores'

import { useSwapPreflight, type SwapPreflightState } from './use-swap-preflight'

type Check = (settings: StorySettings) => Promise<SwapPreflight>

const RESOLVABLE: SwapPreflight = { status: 'resolvable' }
const NOT_INSTALLED: SwapPreflight = { status: 'unresolvable', reason: 'model-not-installed' }
const CHECKING: SwapPreflightState = { status: 'checking' }

const PROVIDER: ProviderInstance = {
  id: 'prov1',
  type: 'openai-compatible',
  displayName: 'prov1',
  apiKey: 'k',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [],
}

function markedSettings(target: string): StorySettings {
  return {
    ...buildStorySettings('adventure', {
      defaultStorySettings: {},
      embeddingModelId: 'Xenova/all-MiniLM-L6-v2',
      embeddingProviderId: null,
      defaultSuggestionCategories: APP_SETTINGS_DEFAULTS.defaultSuggestionCategories,
    }),
    embedding_swap_target: target,
  }
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

let latest: SwapPreflightState | null = null

function Probe({
  settings,
  enabled,
  check,
}: {
  settings: StorySettings | null
  enabled: boolean
  check: Check
}) {
  latest = useSwapPreflight(settings, enabled, check)
  return null
}

function settleInventory(models: InstalledModelInfo[] = []): void {
  const token = installedModelsStore.beginRefresh()
  installedModelsStore.settleRefresh(token, models)
}

// A fresh object per call, as each scan of an unchanged folder returns.
function installedTarget(): InstalledModelInfo {
  return {
    id: 'm',
    dirName: 'm',
    sizeBytes: 1_000,
    corruptMeta: false,
    source: 'custom-import',
    installedAt: 1_700_000_000_000,
    dim: 384,
    files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    missingFiles: [],
  }
}

describe('useSwapPreflight', () => {
  beforeEach(() => {
    latest = null
    installedModelsStore.__reset()
    appSettingsStore.__reset()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('stays checking and checks nothing while its surface is closed', async () => {
    const check = vi.fn<Check>(async () => RESOLVABLE)

    render(<Probe settings={markedSettings('m')} enabled={false} check={check} />)
    await act(async () => {})

    expect(latest).toEqual(CHECKING)
    expect(check).not.toHaveBeenCalled()
  })

  it('reads checking until the first result lands', async () => {
    const pending = deferred<SwapPreflight>()
    const check = vi.fn<Check>(() => pending.promise)

    render(<Probe settings={markedSettings('m')} enabled check={check} />)
    expect(latest).toEqual(CHECKING)

    await act(async () => pending.resolve(NOT_INSTALLED))
    expect(latest).toEqual(NOT_INSTALLED)
  })

  it('checks again when the installed models change, so a reinstall re-enables Resume', async () => {
    let current: SwapPreflight = NOT_INSTALLED
    const check = vi.fn<Check>(async () => current)

    render(<Probe settings={markedSettings('m')} enabled check={check} />)
    await waitFor(() => expect(latest).toEqual(NOT_INSTALLED))

    current = RESOLVABLE
    act(() => settleInventory())
    expect(latest).toEqual(CHECKING)

    await waitFor(() => expect(latest).toEqual(RESOLVABLE))
  })

  it('keeps its result when a rescan lands an unchanged listing', async () => {
    settleInventory([installedTarget()])
    const check = vi.fn<Check>(async () => NOT_INSTALLED)

    render(<Probe settings={markedSettings('m')} enabled check={check} />)
    await waitFor(() => expect(latest).toEqual(NOT_INSTALLED))

    act(() => settleInventory([installedTarget()]))

    expect(latest).toEqual(NOT_INSTALLED)
    await act(async () => {})
    expect(check).toHaveBeenCalledTimes(1)
  })

  it('checks again when the providers change', async () => {
    const noProvider: SwapPreflight = { status: 'unresolvable', reason: 'no-provider' }
    const recheck = deferred<SwapPreflight>()
    const check = vi
      .fn<Check>()
      .mockResolvedValueOnce(noProvider)
      .mockReturnValueOnce(recheck.promise)

    render(<Probe settings={markedSettings('m')} enabled check={check} />)
    await waitFor(() => expect(latest).toEqual(noProvider))

    await act(async () => {
      await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers: [PROVIDER] }))
    })
    expect(latest).toEqual(CHECKING)

    await act(async () => recheck.resolve(RESOLVABLE))
    expect(latest).toEqual(RESOLVABLE)
  })

  it('drops a result whose settings changed while it ran', async () => {
    const first = markedSettings('model-a')
    const second = markedSettings('model-b')
    const late = deferred<SwapPreflight>()
    const check = vi.fn<Check>((settings) =>
      settings === first ? late.promise : Promise.resolve(RESOLVABLE),
    )

    const { rerender } = render(<Probe settings={first} enabled check={check} />)
    rerender(<Probe settings={second} enabled check={check} />)
    await waitFor(() => expect(latest).toEqual(RESOLVABLE))

    await act(async () => late.resolve(NOT_INSTALLED))

    expect(latest).toEqual(RESOLVABLE)
  })

  it('checks afresh when its surface opens again, rather than showing the last result', async () => {
    let current: SwapPreflight = RESOLVABLE
    const check = vi.fn<Check>(async () => current)
    const settings = markedSettings('m')

    const { rerender } = render(<Probe settings={settings} enabled check={check} />)
    await waitFor(() => expect(latest).toEqual(RESOLVABLE))

    rerender(<Probe settings={settings} enabled={false} check={check} />)
    current = NOT_INSTALLED
    rerender(<Probe settings={settings} enabled check={check} />)

    expect(latest).toEqual(CHECKING)
    await waitFor(() => expect(latest).toEqual(NOT_INSTALLED))
  })

  it('reads a check that throws as resolvable, leaving a resume to report the error', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const check = vi.fn<Check>(async () => {
      throw new Error('listing failed')
    })

    render(<Probe settings={markedSettings('m')} enabled check={check} />)

    await waitFor(() => expect(latest).toEqual(RESOLVABLE))
    expect(warn).toHaveBeenCalledWith('embedder.swap_preflight_failed', { error: 'listing failed' })
  })
})
