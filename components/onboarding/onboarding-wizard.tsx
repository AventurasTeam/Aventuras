import { useCallback, useEffect, useReducer, useRef, useState, type ReactElement } from 'react'

import { EmbedderDownloadDialog } from '@/components/compounds/embedder-download-dialog'
import type {
  DialogDriver,
  DialogInit,
  DialogResolution,
} from '@/components/compounds/embedder-download-dialog-machine'
import { useInstalledModels } from '@/hooks/use-installed-models'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useMasterDetailBack } from '@/hooks/use-master-detail-back'
import {
  completeOnboarding,
  onboardingNarrativeModel,
  probeEmbeddingDimForProvider,
  writeOnboardingBasics,
  type OnboardingBasics,
} from '@/lib/actions'
import { PROVIDER_DEFAULTS } from '@/lib/ai'
import { db, runInTransaction, type DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  createEmbedderDownloadDriver,
  embedderPlatformKey,
  executionProvidersFor,
  getCatalogEntry,
  toDialogCatalogEntry,
} from '@/lib/embedder'
import { appliedUiLanguage, rebuildInUiLanguage, t } from '@/lib/i18n'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { BasicsStep } from './basics-step'
import { curatedInstallStateOf } from './curated-install-state'
import { EmbedderStep } from './embedder-step'
import { createOnboardingController, type OnboardingController } from './onboarding-controller'
import {
  initialOnboardingState,
  onboardingReducer,
  providerEmbedderOptions,
  type OnboardingAction,
} from './onboarding-machine'
import { useHandedOverBasics } from './onboarding-session'
import { OnboardingShell } from './onboarding-shell'
import { ProviderConfigStep } from './provider-config-step'
import {
  checkProvider,
  providerFieldFaults,
  testTypedProvider,
  type ProviderFieldFaults,
} from './provider-step'
import { ProviderTypeStep } from './provider-type-step'
import { listingRetryActive, useListingRetry } from './use-listing-retry'

const CTX: DbCtx = { db, runInTransaction }

type DownloadSession = { key: number; init: DialogInit; driver: DialogDriver }

function storedBasics(): OnboardingBasics {
  const { appearance } = appSettingsStore.getAppSettings()
  return {
    themeId: appearance.themeId,
    density: appearance.density,
    uiLanguage: appliedUiLanguage(),
  }
}

export function OnboardingWizard(): ReactElement {
  const handedOver = useHandedOverBasics()
  const [state, reactDispatch] = useReducer(
    onboardingReducer,
    handedOver,
    (handed: OnboardingBasics | null) => initialOnboardingState(storedBasics(), handed),
  )
  // The controller reads state between a dispatch and the next render; the reducer is pure, so
  // applying it here and in React keeps the two equal.
  const stateRef = useRef(state)
  const dispatch = useCallback((action: OnboardingAction) => {
    stateRef.current = onboardingReducer(stateRef.current, action)
    reactDispatch(action)
  }, [])
  const controllerRef = useRef<OnboardingController | null>(null)
  const [download, setDownload] = useState<DownloadSession | null>(null)
  const [focusLanguage, setFocusLanguage] = useState(handedOver !== null)
  if (focusLanguage && state.step !== 1) setFocusLanguage(false)
  if (download !== null && state.step !== 4) setDownload(null)
  const { installed, listingFailed, refresh } = useInstalledModels()
  const focused = useIsRouteFocused()
  const retryListing = useListingRetry({
    active: listingRetryActive(state.step, state.embedder.group),
    listingFailed,
    refresh,
    onFailed: () => dispatch({ type: 'refused', refusal: { kind: 'listing-failed' } }),
  })

  useEffect(() => {
    const controller = createOnboardingController({
      deps: {
        checkProvider,
        testTypedProvider,
        probeEmbedder: (provider, modelId, signal) =>
          probeEmbeddingDimForProvider(provider, modelId, { signal }),
        writeBasics: (basics) => writeOnboardingBasics(basics, CTX),
        completeOnboarding: (exit) => completeOnboarding(exit, CTX),
        narrativeModelFor: (input) => onboardingNarrativeModel(input, PROVIDER_DEFAULTS),
        rebuildInUiLanguage,
        appliedUiLanguage,
        mintProviderId: () => generateId('prov'),
        openDownload: (modelId) => {
          const entry = getCatalogEntry(modelId)
          if (entry === undefined) {
            logger.error('embedder.onboarding_catalog_entry_missing', { modelId })
            return
          }
          setDownload((previous) => ({
            key: (previous?.key ?? 0) + 1,
            init: { kind: 'catalog', entry: toDialogCatalogEntry(entry) },
            driver: createEmbedderDownloadDriver(),
          }))
        },
        notifyStale: () => {
          toast.warning(t('settings:save.stale'))
        },
      },
      dispatch,
      getState: () => stateRef.current,
    })
    controllerRef.current = controller
    return () => {
      controller.dispose()
      controllerRef.current = null
    }
  }, [dispatch])

  useMasterDetailBack(state.step > 1, () => controllerRef.current?.back())

  const closeDownload = (key: number) => {
    setDownload((current) => (current?.key === key ? null : current))
  }

  const resolveDownload = (key: number, result: DialogResolution) => {
    closeDownload(key)
    if (result.kind === 'installed') {
      refresh()
      controllerRef.current?.installed(result.modelId)
    } else if (result.kind === 'error') {
      refresh()
    }
  }

  const exitPending = state.exit.status === 'pending'
  const writingBasics = state.basicsWrite === 'pending'
  const checkRunning = state.check.status === 'running'
  const probeRunning = state.probe.status === 'running'
  const faults: ProviderFieldFaults =
    state.provider === null ? {} : providerFieldFaults(state.provider.type, state.fields)
  const faulted = faults.apiKey !== undefined || faults.endpoint !== undefined
  const curatedWaiting = state.embedder.group === 'curated' && installed === null && !listingFailed

  const primaryDisabled =
    (state.step === 2 && state.provider === null) ||
    (state.step === 3 && faulted) ||
    (state.step === 4 && curatedWaiting)
  const pending =
    (state.step === 1 && writingBasics) ||
    (state.step === 3 && checkRunning) ||
    (state.step === 4 && probeRunning) ||
    (state.exit.status === 'pending' && state.exit.kind === 'finish')
  const error =
    state.exit.status === 'failed'
      ? t('onboarding:errors.exitFailed')
      : state.step === 1 && state.basicsWrite === 'failed'
        ? t('onboarding:errors.basicsWrite')
        : null

  const onPrimary = () => {
    if (state.step !== 4) {
      controllerRef.current?.next()
      return
    }
    const curated =
      state.embedder.group === 'curated'
        ? curatedInstallStateOf(state.embedder.modelId, installed, listingFailed)
        : null
    controllerRef.current?.finish(curated)
  }

  return (
    <>
      <OnboardingShell
        step={state.step}
        primary={state.step === 4 ? 'finish' : 'next'}
        onPrimary={onPrimary}
        primaryDisabled={primaryDisabled}
        pending={pending}
        onSkip={() => controllerRef.current?.skip()}
        onBack={state.step > 1 ? () => controllerRef.current?.back() : undefined}
        exitsDisabled={exitPending || writingBasics}
        error={error}
      >
        {state.step === 1 ? (
          <BasicsStep
            basics={state.basics}
            onLanguageChange={(code) => controllerRef.current?.pickLanguage(code)}
            onThemeChange={(themeId) => dispatch({ type: 'basics-changed', basics: { themeId } })}
            onDensityChange={(density) => dispatch({ type: 'basics-changed', basics: { density } })}
            focusLanguage={focusLanguage}
            disabled={writingBasics || exitPending}
          />
        ) : null}
        {state.step === 2 ? (
          <ProviderTypeStep
            value={state.provider?.type ?? null}
            onChange={(type) => controllerRef.current?.pickType(type)}
            onOtherProviders={() => controllerRef.current?.otherProviders()}
            disabled={exitPending}
          />
        ) : null}
        {state.step === 3 && state.provider !== null ? (
          <ProviderConfigStep
            type={state.provider.type}
            fields={state.fields}
            faults={faults}
            onFieldsChange={(fields) => dispatch({ type: 'fields-changed', fields })}
            test={state.test}
            onTest={() => controllerRef.current?.test()}
            check={state.check}
            onRetry={() => controllerRef.current?.retry()}
            disabled={exitPending || checkRunning}
          />
        ) : null}
        {state.step === 4 ? (
          <EmbedderStep
            value={state.embedder}
            onChange={(choice) => dispatch({ type: 'embedder-picked', choice })}
            providerModels={providerEmbedderOptions(state)}
            probe={state.probe}
            refusal={state.refusal}
            onRetryListing={() => {
              dispatch({ type: 'refusal-cleared' })
              retryListing()
            }}
            onAdvancedSetup={() => controllerRef.current?.advancedSetup()}
            disabled={exitPending || probeRunning}
          />
        ) : null}
      </OnboardingShell>
      {/* Portaled: unfocused, it would paint over whatever the stack shows. */}
      {download !== null && focused ? (
        <EmbedderDownloadDialog
          key={download.key}
          open
          onOpenChange={(next) => {
            if (!next) closeDownload(download.key)
          }}
          init={download.init}
          driver={download.driver}
          onResolve={(result) => resolveDownload(download.key, result)}
          executionProviders={executionProvidersFor(embedderPlatformKey())}
        />
      ) : null}
    </>
  )
}
