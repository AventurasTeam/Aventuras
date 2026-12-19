// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { settingsAddProviderHref, settingsTabHref } from '@/components/app-settings/settings-links'
import {
  AppSettingsStaleStoreError,
  EMBEDDING_PROBE_TIMEOUT_MS,
  type OnboardingBasics,
  type OnboardingExitResult,
  type OnboardingProviderInput,
  type OnboardingProviderType,
} from '@/lib/actions'
import type { CatalogEntry, TestProviderResult } from '@/lib/ai'
import { __resetHttpCallKnownSecrets, logger, registerProviderSecrets } from '@/lib/diagnostics'
import { EMBEDDER_CATALOG, type EmbedderTestResult, type ModelFilesMissing } from '@/lib/embedder'
import { __addTestUiLanguage, __resetUiLanguages, resolveStoredUiLanguage } from '@/lib/i18n'

import {
  createOnboardingController,
  type CuratedInstallState,
  type OnboardingDeps,
} from './onboarding-controller'
import {
  curatedDefaultChoice,
  initialOnboardingState,
  onboardingReducer,
  type FetchOutcome,
  type OnboardingAction,
  type OnboardingLanding,
  type OnboardingState,
  type ProviderFields,
} from './onboarding-machine'
import {
  __resetOnboardingSession,
  setPendingLanding,
  takePendingLanding,
  useHandedOverBasics,
  useOnboardingExited,
} from './onboarding-session'
import { typedProviderValue, type ProviderCheckResult } from './provider-step'

const EN = resolveStoredUiLanguage('en')
const STORED: OnboardingBasics = { themeId: 'system', density: 'default', uiLanguage: EN }
const KEY = 'sk-or-v1-secret-0001'
const ENDPOINT = 'http://localhost:11434/v1'
const CHAT: CatalogEntry = { id: 'openai/gpt-x' }
const EMBED: CatalogEntry = { id: 'nomic-embed-text:latest', embedding: true }
const AT = 1_765_000_000_000
const CURATED = curatedDefaultChoice().modelId
const OTHER_CURATED = EMBEDDER_CATALOG.models.find((model) => model.id !== CURATED)!.id
const FILES_MISSING: ModelFilesMissing = {
  reason: 'model-files-missing',
  corruptMeta: false,
  missingFiles: ['model.onnx'],
}
const LISTED: ProviderCheckResult = { ok: true, entries: [CHAT], at: AT }
const COMPATIBLE_LISTED: ProviderCheckResult = { ok: true, entries: [CHAT, EMBED], at: AT }
const PROBED: EmbedderTestResult = { ok: true, dim: 768, ms: 12 }

const OPENROUTER_INPUT: OnboardingProviderInput = {
  id: 'prov_1',
  type: 'openrouter',
  apiKey: KEY,
  fetched: { entries: [CHAT], at: AT },
}

const COMPATIBLE_INPUT: OnboardingProviderInput = {
  id: 'prov_1',
  type: 'openai-compatible',
  apiKey: '',
  endpoint: ENDPOINT,
  fetched: { entries: [CHAT, EMBED], at: AT },
}

function stubDeps() {
  let minted = 0
  return {
    checkProvider: vi.fn<OnboardingDeps['checkProvider']>(),
    testTypedProvider: vi.fn<OnboardingDeps['testTypedProvider']>(),
    probeEmbedder: vi.fn<OnboardingDeps['probeEmbedder']>(),
    writeBasics: vi.fn<OnboardingDeps['writeBasics']>(async () => ({ stale: false })),
    completeOnboarding: vi.fn<OnboardingDeps['completeOnboarding']>(async () => ({
      narrativeModelId: null,
    })),
    narrativeModelFor: vi.fn<OnboardingDeps['narrativeModelFor']>(() => null),
    rebuildInUiLanguage: vi.fn<OnboardingDeps['rebuildInUiLanguage']>(),
    appliedUiLanguage: vi.fn<OnboardingDeps['appliedUiLanguage']>(() => EN),
    mintProviderId: vi.fn<OnboardingDeps['mintProviderId']>(() => {
      minted += 1
      return `prov_${minted}`
    }),
    openDownload: vi.fn<OnboardingDeps['openDownload']>(),
    notifyStale: vi.fn<OnboardingDeps['notifyStale']>(),
  } satisfies OnboardingDeps
}

function setup() {
  const deps = stubDeps()
  let state: OnboardingState = initialOnboardingState(STORED, null)
  const dispatch = (action: OnboardingAction): void => {
    state = onboardingReducer(state, action)
  }
  const controller = createOnboardingController({ deps, dispatch, getState: () => state })
  return { deps, controller, dispatch, state: () => state }
}

type Harness = ReturnType<typeof setup>

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function toStep3(
  h: Harness,
  type: OnboardingProviderType,
  fields: Partial<ProviderFields>,
): Promise<void> {
  h.controller.next()
  await flush()
  h.controller.pickType(type)
  h.controller.next()
  h.dispatch({ type: 'fields-changed', fields })
}

async function toStep4(
  h: Harness,
  type: OnboardingProviderType,
  fields: Partial<ProviderFields>,
  result: ProviderCheckResult,
): Promise<void> {
  await toStep3(h, type, fields)
  h.deps.checkProvider.mockResolvedValueOnce(result)
  h.controller.next()
  await flush()
}

async function toProviderPick(h: Harness): Promise<void> {
  await toStep4(h, 'openai-compatible', { endpoint: ENDPOINT }, COMPATIBLE_LISTED)
  h.dispatch({ type: 'embedder-picked', choice: { group: 'provider', modelId: EMBED.id } })
}

/** What a remounted wizard would read from the hand-off; the read clears it. */
function readHandOff(): OnboardingBasics | null {
  const { result, unmount } = renderHook(() => useHandedOverBasics())
  const basics = result.current
  unmount()
  return basics
}

function exited(): boolean {
  const { result, unmount } = renderHook(() => useOnboardingExited())
  const value = result.current
  unmount()
  return value
}

/** The holder's landing, left in place for the story list. */
function peekLanding(): OnboardingLanding | null {
  const landing = takePendingLanding()
  if (landing !== null) setPendingLanding(landing)
  return landing
}

beforeEach(() => {
  __resetOnboardingSession()
  // A second bundled language through the test seam: only `en` ships.
  __addTestUiLanguage('qps', { common: {} })
})

afterEach(() => {
  __resetUiLanguages()
  __resetHttpCallKnownSecrets()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Step 1', () => {
  it('a language other than the applied one hands Step 1 over and rebuilds once, writing nothing', () => {
    const h = setup()
    h.dispatch({ type: 'basics-changed', basics: { density: 'compact' } })
    h.controller.pickLanguage('qps')
    expect(h.deps.rebuildInUiLanguage).toHaveBeenCalledExactlyOnceWith('qps')
    expect(h.deps.writeBasics).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    expect(readHandOff()).toStrictEqual({
      themeId: 'system',
      density: 'compact',
      uiLanguage: 'qps',
    })
  })

  it('the applied language hands nothing over and rebuilds nothing', () => {
    const h = setup()
    h.controller.pickLanguage('en')
    expect(h.deps.rebuildInUiLanguage).not.toHaveBeenCalled()
    expect(readHandOff()).toBeNull()
    expect(h.state().basics).toEqual(STORED)
  })

  it('Next writes Step 1 once, rebuilds nothing and advances', async () => {
    const h = setup()
    h.controller.next()
    await flush()
    expect(h.deps.writeBasics).toHaveBeenCalledExactlyOnceWith(STORED)
    expect(h.deps.rebuildInUiLanguage).not.toHaveBeenCalled()
    expect(h.state().step).toBe(2)
  })

  it('a stale write warns and still advances', async () => {
    const h = setup()
    h.deps.writeBasics.mockResolvedValueOnce({ stale: true })
    h.controller.next()
    await flush()
    expect(h.deps.notifyStale).toHaveBeenCalledTimes(1)
    expect(h.state().step).toBe(2)
  })

  it('a failed write keeps Step 1 up with its error', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    h.deps.writeBasics.mockRejectedValueOnce(new Error('disk full'))
    h.controller.next()
    await flush()
    expect(h.state().step).toBe(1)
    expect(h.state().basicsWrite).toBe('failed')
    expect(h.deps.notifyStale).not.toHaveBeenCalled()
  })

  it('Next, a language pick and Skip while the write runs do nothing', async () => {
    const h = setup()
    const write = deferred<{ stale: boolean }>()
    h.deps.writeBasics.mockReturnValueOnce(write.promise)
    h.controller.next()
    h.controller.next()
    h.controller.pickLanguage('qps')
    h.controller.skip()
    expect(h.deps.writeBasics).toHaveBeenCalledTimes(1)
    expect(h.deps.rebuildInUiLanguage).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    write.resolve({ stale: false })
    await flush()
    expect(h.state().step).toBe(2)
  })

  it('a language picked after Back from Step 3 hands over Step 1 alone', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.controller.back()
    h.controller.back()
    expect(h.state().step).toBe(1)
    h.controller.pickLanguage('qps')
    const handed = readHandOff()
    expect(handed).toStrictEqual({ themeId: 'system', density: 'default', uiLanguage: 'qps' })
    expect(JSON.stringify(handed)).not.toContain(KEY)
    const reopened = initialOnboardingState(STORED, handed)
    expect(reopened.step).toBe(1)
    expect(reopened.provider).toBeNull()
    expect(reopened.fields).toEqual({ apiKey: '', endpoint: '' })
  })
})

describe('Step 2', () => {
  it('a new type mints its id once; the same type mints nothing', async () => {
    const h = setup()
    h.controller.next()
    await flush()
    h.controller.pickType('openrouter')
    h.controller.pickType('openrouter')
    expect(h.deps.mintProviderId).toHaveBeenCalledTimes(1)
    expect(h.state().provider).toEqual({ type: 'openrouter', id: 'prov_1' })
    h.controller.pickType('nanogpt')
    expect(h.state().provider).toEqual({ type: 'nanogpt', id: 'prov_2' })
  })
})

describe('Step 3', () => {
  it('native Next passes one signal to one check and advances on ok', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.deps.checkProvider.mockResolvedValueOnce(LISTED)
    h.controller.next()
    await flush()
    expect(h.deps.checkProvider).toHaveBeenCalledExactlyOnceWith(
      typedProviderValue('prov_1', 'openrouter', { apiKey: KEY, endpoint: '' }),
      { signal: expect.any(AbortSignal) },
    )
    expect(h.state().step).toBe(4)
    expect(h.state().fetched).toEqual({ kind: 'listed', entries: [CHAT], at: AT })
  })

  it.each([['auth'], ['unreachable']] as const)(
    'a native %s failure holds Step 3 in its error state, and Retry checks again',
    async (kind) => {
      const h = setup()
      await toStep3(h, 'nanogpt', { apiKey: KEY })
      h.deps.checkProvider.mockResolvedValueOnce({ ok: false, failure: { kind } })
      h.controller.next()
      await flush()
      expect(h.state().step).toBe(3)
      expect(h.state().check).toEqual({ status: 'failed', failure: { kind } })
      h.deps.checkProvider.mockResolvedValueOnce(LISTED)
      h.controller.retry()
      await flush()
      expect(h.deps.checkProvider).toHaveBeenCalledTimes(2)
      expect(h.state().step).toBe(4)
    },
  )

  const compatibleOutcomes: [string, ProviderCheckResult, FetchOutcome][] = [
    ['a list', COMPATIBLE_LISTED, { kind: 'listed', entries: [CHAT, EMBED], at: AT }],
    ['an empty list', { ok: true, entries: [], at: AT }, { kind: 'listed', entries: [], at: AT }],
    ['a failure', { ok: false, failure: { kind: 'unreachable' } }, { kind: 'failed' }],
  ]

  it.each(compatibleOutcomes)(
    'OpenAI-compatible advances on %s, holding it',
    async (_label, result, fetched) => {
      const h = setup()
      await toStep4(h, 'openai-compatible', { endpoint: ENDPOINT }, result)
      expect(h.deps.checkProvider).toHaveBeenCalledTimes(1)
      expect(h.state().step).toBe(4)
      expect(h.state().fetched).toEqual(fetched)
    },
  )

  it('Back while the check runs aborts its signal and drops its late result', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    const check = deferred<ProviderCheckResult>()
    h.deps.checkProvider.mockReturnValueOnce(check.promise)
    h.controller.next()
    const { signal } = h.deps.checkProvider.mock.calls[0][1]
    h.controller.back()
    expect(signal.aborted).toBe(true)
    check.resolve(LISTED)
    await flush()
    expect(h.state().step).toBe(2)
    expect(h.state().fetched).toBeNull()
  })

  it('Skip while the check runs aborts its signal and stamps', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.deps.checkProvider.mockReturnValueOnce(deferred<ProviderCheckResult>().promise)
    h.controller.next()
    const { signal } = h.deps.checkProvider.mock.calls[0][1]
    h.controller.skip()
    await flush()
    expect(signal.aborted).toBe(true)
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({ kind: 'stamp' })
  })

  it('a newer Next aborts the older check and keeps the newer list', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    const older = deferred<ProviderCheckResult>()
    const newer = deferred<ProviderCheckResult>()
    h.deps.checkProvider.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    h.controller.next()
    h.controller.next()
    expect(h.deps.checkProvider.mock.calls[0][1].signal.aborted).toBe(true)
    older.resolve({ ok: true, entries: [{ id: 'stale/model' }], at: AT - 1 })
    await flush()
    expect(h.state().step).toBe(3)
    newer.resolve(LISTED)
    await flush()
    expect(h.state().fetched).toEqual({ kind: 'listed', entries: [CHAT], at: AT })
  })

  it('a key with a trailing newline starts no check and no test', async () => {
    const h = setup()
    h.deps.checkProvider.mockResolvedValue(LISTED)
    h.deps.testTypedProvider.mockResolvedValue({ ok: true })
    await toStep3(h, 'openrouter', { apiKey: `${KEY}\n` })
    h.controller.next()
    h.controller.test()
    expect(h.deps.checkProvider).not.toHaveBeenCalled()
    expect(h.deps.testTypedProvider).not.toHaveBeenCalled()
    expect(h.state().check).toEqual({ status: 'idle' })
  })

  it('an empty OpenAI-compatible endpoint starts no check', async () => {
    const h = setup()
    h.deps.checkProvider.mockResolvedValue(COMPATIBLE_LISTED)
    await toStep3(h, 'openai-compatible', { endpoint: '' })
    h.controller.next()
    expect(h.deps.checkProvider).not.toHaveBeenCalled()
  })

  it('Test shows its result, and one that lands after Back is dropped', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.deps.testTypedProvider.mockResolvedValueOnce({ ok: true })
    h.controller.test()
    await flush()
    expect(h.deps.testTypedProvider).toHaveBeenCalledExactlyOnceWith(
      typedProviderValue('prov_1', 'openrouter', { apiKey: KEY, endpoint: '' }),
      { signal: expect.any(AbortSignal) },
    )
    expect(h.state().test).toEqual({ status: 'done', result: { ok: true } })
    const late = deferred<TestProviderResult>()
    h.deps.testTypedProvider.mockReturnValueOnce(late.promise)
    h.controller.test()
    h.controller.back()
    late.resolve({ ok: false, kind: 'network' })
    await flush()
    h.controller.next()
    expect(h.state().step).toBe(3)
    expect(h.state().test).toEqual({ status: 'idle' })
  })

  it('a second Test while one runs aborts the older and shows the newer result', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    const older = deferred<TestProviderResult>()
    h.deps.testTypedProvider
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce({ ok: false, kind: 'auth', status: 401 })
    h.controller.test()
    h.controller.test()
    expect(h.deps.testTypedProvider.mock.calls[0][1].signal.aborted).toBe(true)
    await flush()
    expect(h.state().test).toEqual({
      status: 'done',
      result: { ok: false, kind: 'auth', status: 401 },
    })
    older.resolve({ ok: true })
    await flush()
    expect(h.state().test).toEqual({
      status: 'done',
      result: { ok: false, kind: 'auth', status: 401 },
    })
  })

  it('a Test that throws shows a network failure, not a Test still running', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.deps.testTypedProvider.mockRejectedValueOnce(new Error('socket hang up'))
    h.controller.test()
    await flush()
    expect(h.state().test).toEqual({ status: 'done', result: { ok: false, kind: 'network' } })
  })
})

describe('Step 4', () => {
  it('a ready curated pick exits with no download', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    await flush()
    expect(h.deps.openDownload).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'finish',
      provider: OPENROUTER_INPUT,
      embedder: { backend: 'local', modelId: CURATED },
    })
  })

  it('an absent curated pick opens the download, and its install runs the exit', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.finish({ kind: 'absent', modelId: CURATED })
    expect(h.deps.openDownload).toHaveBeenCalledExactlyOnceWith(CURATED)
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    h.controller.installed(CURATED)
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'finish',
      provider: OPENROUTER_INPUT,
      embedder: { backend: 'local', modelId: CURATED },
    })
  })

  it('a damaged curated pick is refused inline, with no download and no exit', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.finish({ kind: 'damaged', modelId: CURATED, files: FILES_MISSING })
    await flush()
    expect(h.state().refusal).toEqual({ kind: 'damaged', modelId: CURATED, files: FILES_MISSING })
    expect(h.deps.openDownload).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it('a failed listing is refused inline', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.finish({ kind: 'listing-failed', modelId: CURATED })
    expect(h.state().refusal).toEqual({ kind: 'listing-failed' })
    expect(h.deps.openDownload).not.toHaveBeenCalled()
  })

  it.each<CuratedInstallState>([
    { kind: 'ready', modelId: CURATED },
    { kind: 'absent', modelId: CURATED },
    { kind: 'damaged', modelId: CURATED, files: FILES_MISSING },
  ])('Finish with a $kind install state read for an earlier pick does nothing', async (curated) => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.dispatch({ type: 'embedder-picked', choice: { group: 'curated', modelId: OTHER_CURATED } })
    const before = h.state()
    h.controller.finish(curated)
    await flush()
    expect(h.state()).toBe(before)
    expect(h.deps.openDownload).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it('Finish on a curated pick with no listing answer does nothing', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    const before = h.state()
    h.controller.finish(null)
    await flush()
    expect(h.state()).toBe(before)
    expect(h.deps.openDownload).not.toHaveBeenCalled()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it('a provider pick probes the typed provider and exits with its dimension', async () => {
    const h = setup()
    await toProviderPick(h)
    h.deps.probeEmbedder.mockResolvedValueOnce(PROBED)
    h.controller.finish(null)
    await flush()
    expect(h.deps.probeEmbedder).toHaveBeenCalledExactlyOnceWith(
      typedProviderValue('prov_1', 'openai-compatible', { apiKey: '', endpoint: ENDPOINT }),
      EMBED.id,
      expect.any(AbortSignal),
    )
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'finish',
      provider: COMPATIBLE_INPUT,
      embedder: { backend: 'provider', modelId: EMBED.id, dim: 768 },
    })
  })

  it('a probe failure shows inline and writes nothing; Finish probes again', async () => {
    const h = setup()
    await toProviderPick(h)
    const failure = { ok: false, kind: 'call', message: 'HTTP 404' } as const
    h.deps.probeEmbedder.mockResolvedValueOnce(failure)
    h.controller.finish(null)
    await flush()
    expect(h.state().probe).toEqual({ status: 'failed', failure })
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    h.deps.probeEmbedder.mockResolvedValueOnce(PROBED)
    h.controller.finish(null)
    await flush()
    expect(h.deps.probeEmbedder).toHaveBeenCalledTimes(2)
    expect(h.deps.completeOnboarding).toHaveBeenCalledTimes(1)
  })

  it('a probe past its bound fails as a timeout', async () => {
    vi.useFakeTimers()
    const h = setup()
    await toProviderPick(h)
    // As testEmbedder does, an aborted embed resolves as a failure rather than rejecting.
    h.deps.probeEmbedder.mockImplementationOnce(
      (_provider, _modelId, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            resolve({ ok: false, kind: 'call', message: 'aborted' })
          })
        }),
    )
    h.controller.finish(null)
    await vi.advanceTimersByTimeAsync(EMBEDDING_PROBE_TIMEOUT_MS - 1)
    expect(h.state().probe.status).toBe('running')
    await vi.advanceTimersByTimeAsync(1)
    await flush()
    expect(h.state().probe).toEqual({ status: 'failed', failure: { kind: 'timeout' } })
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it('Back while probing aborts the probe, and its late success runs no exit', async () => {
    const h = setup()
    await toProviderPick(h)
    const probe = deferred<EmbedderTestResult>()
    h.deps.probeEmbedder.mockReturnValueOnce(probe.promise)
    h.controller.finish(null)
    const signal = h.deps.probeEmbedder.mock.calls[0][2]
    h.controller.back()
    expect(signal.aborted).toBe(true)
    probe.resolve(PROBED)
    await flush()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    expect(h.state().step).toBe(3)
  })

  it('a probe whose pick changed meanwhile runs no exit', async () => {
    const h = setup()
    await toProviderPick(h)
    const probe = deferred<EmbedderTestResult>()
    h.deps.probeEmbedder.mockReturnValueOnce(probe.promise)
    h.controller.finish(null)
    h.dispatch({ type: 'embedder-picked', choice: curatedDefaultChoice() })
    probe.resolve(PROBED)
    await flush()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it('a probe that throws fails inline, not a probe still running', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    await toProviderPick(h)
    h.deps.probeEmbedder.mockRejectedValueOnce(new Error('socket hang up'))
    h.controller.finish(null)
    await flush()
    expect(h.state().probe).toEqual({
      status: 'failed',
      failure: { ok: false, kind: 'call', message: 'socket hang up' },
    })
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
  })

  it.each([
    ['Skip', (h: Harness) => h.controller.skip()],
    ['the advanced-setup link', (h: Harness) => h.controller.advancedSetup()],
  ])('%s while probing aborts the probe and seeds the provider', async (_label, press) => {
    const h = setup()
    await toProviderPick(h)
    h.deps.probeEmbedder.mockReturnValueOnce(deferred<EmbedderTestResult>().promise)
    h.controller.finish(null)
    const signal = h.deps.probeEmbedder.mock.calls[0][2]
    press(h)
    await flush()
    expect(signal.aborted).toBe(true)
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'seed',
      provider: COMPATIBLE_INPUT,
    })
  })

  it("a failed exit after a probe's success leaves no probe running", async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    await toProviderPick(h)
    h.deps.probeEmbedder.mockResolvedValueOnce(PROBED)
    h.deps.completeOnboarding.mockRejectedValueOnce(new Error('disk full'))
    h.controller.finish(null)
    await flush()
    expect(h.state().exit).toEqual({ status: 'failed' })
    expect(h.state().probe).toEqual({ status: 'idle' })
  })
})

describe('the exit', () => {
  it('sets the landing before the exit runs and marks the session exited on success', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.deps.narrativeModelFor.mockReturnValue(CHAT.id)
    const exit = deferred<OnboardingExitResult>()
    h.deps.completeOnboarding.mockReturnValueOnce(exit.promise)
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    expect(h.deps.narrativeModelFor).toHaveBeenCalledWith(OPENROUTER_INPUT)
    expect(peekLanding()).toEqual({ kind: 'toast', providerType: 'openrouter', modelId: CHAT.id })
    expect(h.state().exit).toEqual({ status: 'pending', kind: 'finish' })
    expect(exited()).toBe(false)
    exit.resolve({ narrativeModelId: CHAT.id })
    await flush()
    expect(exited()).toBe(true)
    expect(h.state().exit).toEqual({ status: 'done' })
  })

  it('a stale exit warns, keeps the landing, marks the session exited and is done', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.deps.completeOnboarding.mockRejectedValueOnce(new AppSettingsStaleStoreError())
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    await flush()
    expect(h.deps.notifyStale).toHaveBeenCalledTimes(1)
    expect(exited()).toBe(true)
    expect(h.state().exit).toEqual({ status: 'done' })
    expect(peekLanding()).not.toBeNull()
  })

  it('a failed exit clears the landing and leaves the exits live', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.deps.completeOnboarding.mockRejectedValueOnce(new Error('disk full'))
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    await flush()
    expect(peekLanding()).toBeNull()
    expect(exited()).toBe(false)
    expect(h.state().exit).toEqual({ status: 'failed' })
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledTimes(2)
    expect(h.deps.completeOnboarding).toHaveBeenLastCalledWith({
      kind: 'seed',
      provider: OPENROUTER_INPUT,
    })
  })

  it('a landing that cannot be computed fails the exit and leaves the exits live', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.deps.narrativeModelFor.mockImplementationOnce(() => {
      throw new Error('table unreadable')
    })
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    await flush()
    expect(h.deps.completeOnboarding).not.toHaveBeenCalled()
    expect(peekLanding()).toBeNull()
    expect(h.state().exit).toEqual({ status: 'failed' })
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'seed',
      provider: OPENROUTER_INPUT,
    })
  })

  it('a second exit while one is pending writes once', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    const exit = deferred<OnboardingExitResult>()
    h.deps.completeOnboarding.mockReturnValueOnce(exit.promise)
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    h.controller.finish({ kind: 'ready', modelId: CURATED })
    h.controller.skip()
    h.controller.advancedSetup()
    h.controller.back()
    expect(h.deps.completeOnboarding).toHaveBeenCalledTimes(1)
    expect(h.state().step).toBe(4)
    exit.resolve({ narrativeModelId: null })
    await flush()
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledTimes(1)
  })

  it("Skip on Step 1 writes Step 1's values, then the stamp, landing on the story list", async () => {
    const h = setup()
    h.dispatch({ type: 'basics-changed', basics: { density: 'compact' } })
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'skip-basics',
      basics: { ...STORED, density: 'compact' },
    })
    expect(h.deps.writeBasics).not.toHaveBeenCalled()
    expect(h.deps.narrativeModelFor).not.toHaveBeenCalled()
    expect(peekLanding()).toEqual({ kind: 'story-list' })
  })

  it('Skip on Step 2 stamps, landing on the story list', async () => {
    const h = setup()
    h.controller.next()
    await flush()
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({ kind: 'stamp' })
    expect(peekLanding()).toEqual({ kind: 'story-list' })
  })

  it("Step 2's footer link stamps and lands on the add-provider picker", async () => {
    const h = setup()
    h.controller.next()
    await flush()
    h.controller.pickType('openrouter')
    h.controller.otherProviders()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({ kind: 'stamp' })
    expect(peekLanding()).toEqual({ kind: 'settings', href: settingsAddProviderHref() })
  })

  it('Skip on Step 3 stamps', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({ kind: 'stamp' })
  })

  it('Skip on Step 4 seeds the provider with no embedder, landing on the story list', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.skip()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'seed',
      provider: OPENROUTER_INPUT,
    })
    expect(h.deps.narrativeModelFor).toHaveBeenCalledWith(OPENROUTER_INPUT)
    expect(peekLanding()).toEqual({ kind: 'story-list' })
  })

  it('the advanced-setup link seeds the provider and lands on Embedding models', async () => {
    const h = setup()
    await toStep4(h, 'openrouter', { apiKey: KEY }, LISTED)
    h.controller.advancedSetup()
    await flush()
    expect(h.deps.completeOnboarding).toHaveBeenCalledExactlyOnceWith({
      kind: 'seed',
      provider: OPENROUTER_INPUT,
    })
    expect(peekLanding()).toEqual({
      kind: 'settings',
      href: settingsTabHref('embedding-models'),
    })
  })

  const failedExits: [string, (h: Harness) => Promise<void>, (h: Harness) => void, object][] = [
    [
      'Finish',
      (h) => toStep4(h, 'openrouter', { apiKey: KEY }, LISTED),
      (h) => h.controller.finish({ kind: 'ready', modelId: CURATED }),
      { trigger: 'finish', exit: 'finish', type: 'openrouter' },
    ],
    [
      'Skip on Step 4',
      (h) => toStep4(h, 'openrouter', { apiKey: KEY }, LISTED),
      (h) => h.controller.skip(),
      { trigger: 'skip', exit: 'seed', type: 'openrouter' },
    ],
    [
      'the advanced-setup link',
      (h) => toStep4(h, 'openrouter', { apiKey: KEY }, LISTED),
      (h) => h.controller.advancedSetup(),
      { trigger: 'advanced-setup', exit: 'seed', type: 'openrouter' },
    ],
    [
      'Skip on Step 3',
      (h) => toStep3(h, 'openrouter', { apiKey: KEY }),
      (h) => h.controller.skip(),
      { trigger: 'skip', exit: 'stamp' },
    ],
  ]

  it.each(failedExits)(
    "a failed exit's log after %s names its trigger and provider type, and holds no registered key",
    async (_label, reach, press, fields) => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      registerProviderSecrets({ apiKey: KEY })
      const h = setup()
      await reach(h)
      h.deps.completeOnboarding.mockRejectedValueOnce(new Error(`insert failed near ${KEY}`))
      press(h)
      await flush()
      expect(error).toHaveBeenCalledExactlyOnceWith('action_layer.onboarding_exit_failed', {
        ...fields,
        error: 'insert failed near ***',
      })
    },
  )

  it('dispose aborts a running check', async () => {
    const h = setup()
    await toStep3(h, 'openrouter', { apiKey: KEY })
    const check = deferred<ProviderCheckResult>()
    h.deps.checkProvider.mockReturnValueOnce(check.promise)
    h.controller.next()
    const { signal } = h.deps.checkProvider.mock.calls[0][1]
    h.controller.dispose()
    expect(signal.aborted).toBe(true)
    check.resolve(LISTED)
    await flush()
    expect(h.state().step).toBe(3)
  })
})
