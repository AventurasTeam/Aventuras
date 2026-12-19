import { boundedSignal } from '@/lib/abort'
import {
  AppSettingsStaleStoreError,
  EMBEDDING_PROBE_TIMEOUT_MS,
  type OnboardingBasics,
  type OnboardingExit,
  type OnboardingExitResult,
  type OnboardingProviderInput,
} from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import type { EmbedderTestResult } from '@/lib/embedder'
import { resolveStoredUiLanguage, type UiLanguage } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'

import {
  landingFor,
  type OnboardingAction,
  type OnboardingExitKind,
  type OnboardingState,
  type ProviderCheckFailure,
} from './onboarding-machine'
import {
  clearPendingLanding,
  handOverBasics,
  markOnboardingExited,
  setPendingLanding,
} from './onboarding-session'
import {
  providerFieldFaults,
  typedProviderValue,
  type checkProvider,
  type testTypedProvider,
} from './provider-step'

export type OnboardingDeps = {
  checkProvider: typeof checkProvider
  testTypedProvider: typeof testTypedProvider
  probeEmbedder: (
    provider: ProviderInstance,
    modelId: string,
    signal: AbortSignal,
  ) => Promise<EmbedderTestResult>
  writeBasics: (basics: OnboardingBasics) => Promise<{ stale: boolean }>
  completeOnboarding: (exit: OnboardingExit) => Promise<OnboardingExitResult>
  narrativeModelFor: (input: OnboardingProviderInput) => string | null
  rebuildInUiLanguage: (code: string) => void
  appliedUiLanguage: () => UiLanguage
  mintProviderId: () => string
  openDownload: (modelId: string) => void
  notifyStale: () => void
}

/** How a curated pick stands on disk, from the gate on the would-be local default (I7, D1). */
export type CuratedInstallState =
  | { kind: 'ready' }
  | { kind: 'absent' }
  | { kind: 'damaged'; corruptMeta: boolean; missingFiles: readonly string[] }
  | { kind: 'listing-failed' }

export type OnboardingController = {
  pickLanguage: (code: string) => void
  pickType: (type: OnboardingProviderInput['type']) => void
  next: () => void
  retry: () => void
  test: () => void
  back: () => void
  skip: () => void
  otherProviders: () => void
  advancedSetup: () => void
  finish: (curated: CuratedInstallState | null) => void
  installed: (modelId: string) => void
  dispose: () => void
}

type CallSlot = 'check' | 'test' | 'probe'

type Call = {
  signal: AbortSignal
  token: number
  /** False once Back, Skip, a newer call in its slot or dispose aborted it. */
  live: () => boolean
  done: () => void
}

function hasFieldFault(state: OnboardingState): boolean {
  if (state.type === null) return true
  const faults = providerFieldFaults(state.type, state.fields)
  return faults.apiKey !== undefined || faults.endpoint !== undefined
}

function typedValueOf(state: OnboardingState): ProviderInstance | null {
  return state.type === null || state.providerId === null
    ? null
    : typedProviderValue(state.providerId, state.type, state.fields)
}

/** The exit's provider: Step 3's minted id, the typed values and the fetch's outcome. */
function providerInputOf(state: OnboardingState): OnboardingProviderInput | null {
  const { type, providerId, fetched, fields } = state
  if (type === null || providerId === null || fetched === null) return null
  return {
    id: providerId,
    type,
    apiKey: fields.apiKey,
    ...(type === 'openai-compatible' ? { endpoint: fields.endpoint } : {}),
    fetched: fetched.kind === 'listed' ? { entries: fetched.entries, at: fetched.at } : null,
  }
}

function loggable(error: unknown): string {
  return redactSecretsInText(messageOf(error))
}

export function createOnboardingController({
  deps,
  dispatch,
  getState,
}: {
  deps: OnboardingDeps
  dispatch: (action: OnboardingAction) => void
  getState: () => OnboardingState
}): OnboardingController {
  let token = 0
  const calls: Record<CallSlot, AbortController | null> = { check: null, test: null, probe: null }
  // Beside the reducer's state: the container's getState may not reflect a dispatch until the
  // next render, and a second press in that window must not start a second write.
  let writingBasics = false
  let exit: 'idle' | 'running' | 'done' = 'idle'

  function begin(slot: CallSlot): Call {
    calls[slot]?.abort()
    const controller = new AbortController()
    calls[slot] = controller
    token += 1
    return {
      signal: controller.signal,
      token,
      live: () => !controller.signal.aborted,
      done: () => {
        if (calls[slot] === controller) calls[slot] = null
      },
    }
  }

  function abort(...slots: CallSlot[]): void {
    for (const slot of slots) {
      calls[slot]?.abort()
      calls[slot] = null
    }
  }

  function exiting(state: OnboardingState): boolean {
    return exit !== 'idle' || state.exit.status === 'pending' || state.exit.status === 'done'
  }

  // The reducer ends a probe only by failure; setting the pick again drops a running one to idle.
  function settleProbe(state: OnboardingState): void {
    if (state.probe.status === 'running') {
      dispatch({ type: 'embedder-picked', choice: state.embedder })
    }
  }

  async function runExit(
    value: OnboardingExit,
    kind: OnboardingExitKind,
    state: OnboardingState,
  ): Promise<void> {
    if (exiting(state)) return
    exit = 'running'
    const narrativeModelId =
      value.kind === 'seed' || value.kind === 'finish'
        ? deps.narrativeModelFor(value.provider)
        : null
    // Before the exit: its rehydrate flips the root gate, which can mount the story list first.
    setPendingLanding(landingFor(kind, state, narrativeModelId))
    dispatch({ type: 'exit-started', kind })
    try {
      await deps.completeOnboarding(value)
    } catch (error) {
      if (!(error instanceof AppSettingsStaleStoreError)) {
        exit = 'idle'
        clearPendingLanding()
        logger.error('action_layer.onboarding_exit_failed', {
          exit: value.kind,
          error: loggable(error),
        })
        dispatch({ type: 'exit-failed' })
        return
      }
      // Committed: C2's stale store is done, never a second write.
      logger.warn('action_layer.onboarding_write_stale', { write: value.kind })
      deps.notifyStale()
    }
    exit = 'done'
    markOnboardingExited()
    dispatch({ type: 'exit-done' })
  }

  async function writeBasics(state: OnboardingState): Promise<void> {
    if (writingBasics || state.basicsWrite === 'pending') return
    writingBasics = true
    dispatch({ type: 'basics-write-started' })
    try {
      const { stale } = await deps.writeBasics(state.basics)
      if (stale) {
        logger.warn('action_layer.onboarding_write_stale', { write: 'basics' })
        deps.notifyStale()
      }
      dispatch({ type: 'basics-written' })
    } catch (error) {
      logger.error('action_layer.onboarding_basics_write_failed', { error: loggable(error) })
      dispatch({ type: 'basics-write-failed' })
    } finally {
      writingBasics = false
    }
  }

  function startCheck(state: OnboardingState): void {
    const value = typedValueOf(state)
    if (value === null || hasFieldFault(state)) return
    const compatible = value.type === 'openai-compatible'
    const call = begin('check')
    dispatch({ type: 'check-started', token: call.token })
    // OpenAI-compatible advances whatever the fetch's outcome; a native failure holds Step 3.
    const failed = (failure: ProviderCheckFailure): OnboardingAction =>
      compatible
        ? { type: 'check-succeeded', token: call.token, fetched: { kind: 'failed' } }
        : { type: 'check-failed', token: call.token, failure }
    void deps.checkProvider(value, { signal: call.signal }).then(
      (result) => {
        if (!call.live()) return
        call.done()
        dispatch(
          result.ok
            ? {
                type: 'check-succeeded',
                token: call.token,
                fetched: { kind: 'listed', entries: result.entries, at: result.at },
              }
            : failed(result.failure),
        )
      },
      (error: unknown) => {
        if (!call.live()) return
        call.done()
        logger.error('provider.onboarding_check_threw', {
          type: value.type,
          error: loggable(error),
        })
        dispatch(failed({ kind: 'unreachable' }))
      },
    )
  }

  function startProbe(
    state: OnboardingState,
    provider: OnboardingProviderInput,
    modelId: string,
  ): void {
    const value = typedValueOf(state)
    if (value === null || state.probe.status === 'running') return
    const call = begin('probe')
    const bounded = boundedSignal(call.signal, EMBEDDING_PROBE_TIMEOUT_MS)
    dispatch({ type: 'probe-started', token: call.token })
    void deps.probeEmbedder(value, modelId, bounded.signal).then(
      (result) => {
        bounded.dispose()
        if (!call.live()) return
        call.done()
        if (!result.ok) {
          dispatch({
            type: 'probe-failed',
            token: call.token,
            failure: bounded.expired() ? { kind: 'timeout' } : result,
          })
          return
        }
        const now = getState()
        if (now.probe.status !== 'running' || now.probe.token !== call.token) return
        settleProbe(now)
        void runExit(
          { kind: 'finish', provider, embedder: { backend: 'provider', modelId, dim: result.dim } },
          'finish',
          now,
        )
      },
      (error: unknown) => {
        bounded.dispose()
        if (!call.live()) return
        call.done()
        logger.error('embedder.onboarding_probe_threw', {
          type: value.type,
          modelId,
          error: loggable(error),
        })
        dispatch({
          type: 'probe-failed',
          token: call.token,
          failure: { ok: false, kind: 'call', message: loggable(error) },
        })
      },
    )
  }

  return {
    pickLanguage(code) {
      const state = getState()
      if (state.step !== 1 || exiting(state) || writingBasics || state.basicsWrite === 'pending') {
        return
      }
      const uiLanguage = resolveStoredUiLanguage(code)
      if (uiLanguage === deps.appliedUiLanguage()) {
        dispatch({ type: 'basics-changed', basics: { uiLanguage } })
        return
      }
      // Step 1's three picks and nothing else: the remount drops Steps 2-3, a typed key included.
      handOverBasics({
        themeId: state.basics.themeId,
        density: state.basics.density,
        uiLanguage,
      })
      deps.rebuildInUiLanguage(uiLanguage)
    },

    pickType(type) {
      const state = getState()
      if (state.step !== 2 || exiting(state) || state.type === type) return
      dispatch({ type: 'type-picked', providerType: type, providerId: deps.mintProviderId() })
    },

    next() {
      const state = getState()
      if (exiting(state)) return
      if (state.step === 1) void writeBasics(state)
      else if (state.step === 2) dispatch({ type: 'next' })
      else if (state.step === 3) startCheck(state)
    },

    retry() {
      const state = getState()
      if (state.step === 3 && !exiting(state)) startCheck(state)
    },

    test() {
      const state = getState()
      const value = typedValueOf(state)
      if (state.step !== 3 || exiting(state) || value === null || hasFieldFault(state)) return
      const call = begin('test')
      dispatch({ type: 'test-started', token: call.token })
      void deps.testTypedProvider(value, { signal: call.signal }).then(
        (result) => {
          if (!call.live()) return
          call.done()
          dispatch({ type: 'test-finished', token: call.token, result })
        },
        (error: unknown) => {
          if (!call.live()) return
          call.done()
          logger.error('provider.onboarding_test_threw', {
            type: value.type,
            error: loggable(error),
          })
          dispatch({
            type: 'test-finished',
            token: call.token,
            result: { ok: false, kind: 'network' },
          })
        },
      )
    },

    back() {
      const state = getState()
      if (exiting(state) || writingBasics) return
      abort('check', 'test', 'probe')
      dispatch({ type: 'back' })
    },

    skip() {
      const state = getState()
      if (exiting(state) || writingBasics || state.basicsWrite === 'pending') return
      abort('check', 'test', 'probe')
      if (state.step === 1) {
        void runExit({ kind: 'skip-basics', basics: state.basics }, 'skip', state)
        return
      }
      if (state.step !== 4) {
        void runExit({ kind: 'stamp' }, 'skip', state)
        return
      }
      const provider = providerInputOf(state)
      if (provider === null) return
      settleProbe(state)
      void runExit({ kind: 'seed', provider }, 'skip', state)
    },

    otherProviders() {
      const state = getState()
      if (state.step === 2 && !exiting(state)) {
        void runExit({ kind: 'stamp' }, 'step2-footer', state)
      }
    },

    advancedSetup() {
      const state = getState()
      const provider = providerInputOf(state)
      if (state.step !== 4 || exiting(state) || provider === null) return
      abort('probe')
      settleProbe(state)
      void runExit({ kind: 'seed', provider }, 'advanced-setup', state)
    },

    finish(curated) {
      const state = getState()
      if (state.step !== 4 || exiting(state)) return
      const provider = providerInputOf(state)
      if (provider === null) return
      const { group, modelId } = state.embedder
      if (group === 'provider') {
        startProbe(state, provider, modelId)
        return
      }
      if (curated === null) return
      switch (curated.kind) {
        case 'ready':
          void runExit(
            { kind: 'finish', provider, embedder: { backend: 'local', modelId } },
            'finish',
            state,
          )
          return
        case 'absent':
          deps.openDownload(modelId)
          return
        case 'damaged':
          dispatch({
            type: 'refused',
            refusal: {
              kind: 'damaged',
              modelId,
              corruptMeta: curated.corruptMeta,
              missingFiles: curated.missingFiles,
            },
          })
          return
        case 'listing-failed':
          dispatch({ type: 'refused', refusal: { kind: 'listing-failed' } })
      }
    },

    installed(modelId) {
      const state = getState()
      const provider = providerInputOf(state)
      if (state.step !== 4 || exiting(state) || provider === null) return
      void runExit(
        { kind: 'finish', provider, embedder: { backend: 'local', modelId } },
        'finish',
        state,
      )
    },

    dispose() {
      abort('check', 'test', 'probe')
    },
  }
}
