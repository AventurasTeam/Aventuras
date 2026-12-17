import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import { ReindexConfirmDialog } from '@/components/embedder/reindex-confirm-dialog'
import {
  SwapDialog,
  type SwapCandidate,
  type SwapTargetProbe,
} from '@/components/embedder/swap-dialog'
import { swapResumeDisabledReason } from '@/components/embedder/swap-preflight-copy'
import { SwapPreflightNotice } from '@/components/embedder/swap-preflight-notice'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import { useSwapPreflight } from '@/hooks/use-swap-preflight'
import { useSwapResumeActions } from '@/hooks/use-swap-resume-actions'
import {
  AppSettingsStaleStoreError,
  declineEmbeddingUpgrade,
  ensureProviderEmbeddingDim,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type DeclineEmbeddingUpgradeFn,
  type ProviderEmbeddingDimInput,
  type ProviderEmbeddingDimResult,
} from '@/lib/actions'
import { resolveModelCapabilities } from '@/lib/ai'
import {
  db,
  embeddingTargetKey,
  runInTransaction,
  sameEmbeddingTarget,
  type EmbeddingTarget,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  EmbedderInitError,
  embedderPlatformKey,
  isInstalledModelReady,
  providerEmbeddingBlock,
  resolveStoryEmbedderHealth,
  storyEmbedderModelLabel,
  type EmbedderPlatformKey,
} from '@/lib/embedder'
import {
  checkSwapTarget,
  countStoryEmbeddableRows,
  refreshEmbeddingStatus,
  reindexStoryNow,
  relabelStory,
  RelabelBlockedError,
  RelabelDimMismatchError,
  startStorySwap,
  SwapConfigError,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  embedderSwapStore,
  embeddingStatusStore,
  openEmbedderSwapDialog,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { resolveStoryEmbedderDisplay } from './embedder-display'
import { EmbedderDisplayFields } from './embedder-display-fields'
import { resolveEmbedderActionStates, resolveEmbedderBanner } from './embedder-status'

const ctx = { db, runInTransaction }

const declineStoryUpgrade: DeclineEmbeddingUpgradeFn = (storyId, modelId) =>
  declineEmbeddingUpgrade(storyId, modelId, ctx)

const startStorySwapNow = (storyId: string, target: EmbeddingTarget) =>
  startStorySwap(storyId, target, ctx)

const relabelStoryNow = (storyId: string, target: EmbeddingTarget) =>
  relabelStory(storyId, target, ctx)

type MemoryPanelProps = {
  storyId: string
  settings: StorySettings
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Injectable seam for stories/tests — defaults to lib/actions' declineEmbeddingUpgrade. */
  declineUpgrade?: DeclineEmbeddingUpgradeFn
  /** Injectable seam for stories/tests — defaults to lib/embedder-swap's reindexStoryNow. */
  reindexNow?: (storyId: string) => Promise<unknown>
  /** Injectable seam for stories/tests — defaults to lib/embedder-swap's startStorySwap. */
  startSwap?: (storyId: string, target: EmbeddingTarget) => Promise<unknown>
  /** Injectable seam for stories/tests — defaults to lib/embedder-swap's relabelStory. */
  relabel?: (storyId: string, target: EmbeddingTarget) => Promise<unknown>
  /** Defaults to ensureProviderEmbeddingDim(input, ctx). */
  ensureDimension?: (input: ProviderEmbeddingDimInput) => Promise<ProviderEmbeddingDimResult>
  /** Defaults to `embedderPlatformKey()`; null (an unknown platform) hides the EP line. */
  platformKey?: EmbedderPlatformKey | null
  /** Whether the Memory tab is shown; each false→true change rescans the installed models. */
  active: boolean
  disabled?: boolean
  disabledReason?: string
}

type EnsureDimension = NonNullable<MemoryPanelProps['ensureDimension']>

const ensureDimensionNow: EnsureDimension = (input) => ensureProviderEmbeddingDim(input, ctx)

const PROBING: SwapTargetProbe = { status: 'probing' }
const READY: SwapTargetProbe = { status: 'ready' }

function probeOutcome(result: ProviderEmbeddingDimResult): SwapTargetProbe {
  if (result.ok) return READY
  return { status: 'failed', failure: { kind: result.kind, message: result.message } }
}

/**
 * The swap gate's probe state per target key. A result lands only for its own request while its
 * target is a candidate; closing the dialog drops nothing, so a reopen shows what settled.
 */
function useSwapTargetProbes(
  storyId: string,
  candidates: readonly SwapCandidate[],
  providers: readonly ProviderInstance[],
  ensureDimension: EnsureDimension,
): {
  targetProbes: ReadonlyMap<string, SwapTargetProbe>
  probeTarget: (target: EmbeddingTarget) => void
} {
  const probesRef = useRef<ReadonlyMap<string, SwapTargetProbe>>(new Map())
  const [targetProbes, setTargetProbes] = useState<ReadonlyMap<string, SwapTargetProbe>>(
    () => new Map(),
  )
  // A key's in-flight request; a pruned key loses its token, so that request's result is dropped.
  const inFlight = useRef(new Map<string, number>())
  const lastToken = useRef(0)

  const publish = useCallback((change: (probes: Map<string, SwapTargetProbe>) => void) => {
    const next = new Map(probesRef.current)
    change(next)
    probesRef.current = next
    setTargetProbes(next)
  }, [])

  useEffect(() => {
    const keys = new Set(candidates.map((candidate) => embeddingTargetKey(candidate.target)))
    for (const key of [...inFlight.current.keys()]) {
      if (!keys.has(key)) inFlight.current.delete(key)
    }
    if ([...probesRef.current.keys()].every((key) => keys.has(key))) return
    publish((probes) => {
      for (const key of [...probes.keys()]) {
        if (!keys.has(key)) probes.delete(key)
      }
    })
  }, [candidates, publish])

  const probeTarget = useCallback(
    (target: EmbeddingTarget) => {
      const { providerId, modelId } = target
      if (target.backend !== 'provider' || providerId == null) return
      const key = embeddingTargetKey(target)
      if (resolveModelCapabilities(providerId, modelId, providers)?.embeddingDim != null) {
        inFlight.current.delete(key)
        publish((probes) => probes.set(key, READY))
        return
      }
      // A failed target reruns on a pick; a probing one has its answer coming.
      if (inFlight.current.has(key)) return
      const token = ++lastToken.current
      inFlight.current.set(key, token)
      publish((probes) => probes.set(key, PROBING))
      const current = () => inFlight.current.get(key) === token
      const settle = (probe: SwapTargetProbe) => {
        if (!current()) return
        inFlight.current.delete(key)
        publish((probes) => probes.set(key, probe))
      }
      ensureDimension({ providerId, modelId }).then(
        (result) => settle(probeOutcome(result)),
        (error: unknown) => {
          // The dimension landed and only the store's re-read failed: C2's "saved, but stale".
          if (error instanceof AppSettingsStaleStoreError) {
            if (current()) toast.warning(t('settings:save.stale'))
            settle(READY)
            return
          }
          logger.warn('embedder.swap_target_dim_probe_failed', {
            storyId,
            modelId,
            error: messageOf(error),
          })
          settle({ status: 'failed', failure: { kind: 'init', message: messageOf(error) } })
        },
      )
    },
    [storyId, providers, ensureDimension, publish],
  )

  return { targetProbes, probeTarget }
}

/**
 * Story-scoped memory resolution surface (model-management.md → Staleness
 * UI). Swap / re-index / relabel commit straight through the embedder engine,
 * not the save bar — this panel intentionally doesn't join
 * `useStorySettingsSection`.
 */
export function MemoryPanel({
  storyId,
  settings,
  listInstalled,
  declineUpgrade = declineStoryUpgrade,
  reindexNow = reindexStoryNow,
  startSwap = startStorySwapNow,
  relabel = relabelStoryNow,
  ensureDimension = ensureDimensionNow,
  platformKey = embedderPlatformKey(),
  active,
  disabled = false,
  disabledReason,
}: MemoryPanelProps) {
  const staleTotal = embeddingStatusStore.useEmbeddingStatus((s) =>
    embeddingStatusStore.staleTotalFor(s, storyId),
  )
  const [reindexConfirmOpen, setReindexConfirmOpen] = useState(false)
  const [reindexRowCount, setReindexRowCount] = useState<number | null>(null)
  const dialogOpen = embedderSwapStore.useSwap((s) => s.dialog?.storyId === storyId)
  const progress = embedderSwapStore.useSwap((s) => embedderSwapStore.progressFor(s, storyId))
  const swapMarkerStored = settings.embedding_swap_target != null
  const reindexRunning = progress != null
  const resumeOpen = swapMarkerStored && !reindexRunning
  // The story seam reaches the pre-flight too, so a story controls what the card's check lists.
  const preflightCheck = useCallback(
    (current: StorySettings) => checkSwapTarget(current, listInstalled),
    [listInstalled],
  )
  const preflight = useSwapPreflight(settings, resumeOpen, preflightCheck)
  const lastError = embedderSwapStore.useSwap((s) => embedderSwapStore.lastErrorFor(s, storyId))

  const { installed, listingFailed, refresh: rescanInstalled } = useInstalledModels(listInstalled)
  // The shell keeps every tab mounted, so being shown again is the only cue to rescan.
  const wasActive = useRef(active)
  useEffect(() => {
    if (active && !wasActive.current) rescanInstalled()
    wasActive.current = active
  }, [active, rescanInstalled])
  const appEmbeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const appEmbeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const appEmbeddingBackend = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.embeddingBackend,
  )
  const providers = appSettingsStore.useAppSettings((s) => s.providers)

  const health = resolveStoryEmbedderHealth(settings, installed, providers)
  const display = resolveStoryEmbedderDisplay(settings, installed, providers, platformKey)
  const banner = resolveEmbedderBanner({
    staleTotal,
    health,
    modelLabel: display.modelLabel,
    swapMarkerStored,
    reindexRunning,
    listingFailed,
  })
  const { switchEmbedder: switchState, reindexNow: reindexState } = resolveEmbedderActionStates({
    generationBlocked: disabled,
    generationReason: disabledReason,
    reindexRunning,
    swapMarkerStored,
    health,
    listingFailed,
  })
  const reindexBlocked = reindexState.disabled

  useEffect(() => {
    void refreshEmbeddingStatus(storyId)
  }, [storyId])

  const storyTarget = useMemo<EmbeddingTarget>(
    () => ({
      modelId: settings.embedding_model_id,
      backend: settings.embeddingBackend,
      providerId: settings.embedding_provider_id,
    }),
    [settings.embedding_model_id, settings.embeddingBackend, settings.embedding_provider_id],
  )

  const candidates = useMemo<SwapCandidate[]>(() => {
    const candidate = (target: EmbeddingTarget, label: string, sourceLabel: string) => ({
      target,
      label,
      sourceLabel,
      // The whole target, not the model id: a story on a provider's copy of a
      // model must still be offered the local copy, which is a different
      // embedder that happens to share a name.
      isCurrent: sameEmbeddingTarget(target, storyTarget),
    })

    const local = (installed ?? [])
      .filter(isInstalledModelReady)
      .map((model) =>
        candidate(
          { modelId: model.id, backend: 'local' },
          storyEmbedderModelLabel({ embeddingBackend: 'local', embedding_model_id: model.id }) ??
            model.id,
          t('storySettings:swap.sourceLocal'),
        ),
      )
    const provider = providers.find((p) => p.id === appEmbeddingProviderId)
    if (
      provider === undefined ||
      providerEmbeddingBlock(provider) !== null ||
      appEmbeddingModelId == null ||
      appEmbeddingModelId.trim() === ''
    ) {
      return local
    }

    // Deliberately NOT de-duplicated by model id: a model installed locally and
    // also served by the provider is two embedders the user can choose between.
    return [
      ...local,
      candidate(
        { modelId: appEmbeddingModelId, backend: 'provider', providerId: appEmbeddingProviderId },
        storyEmbedderModelLabel({
          embeddingBackend: 'provider',
          embedding_model_id: appEmbeddingModelId,
        }) ?? appEmbeddingModelId,
        provider.displayName,
      ),
    ]
  }, [installed, providers, appEmbeddingProviderId, appEmbeddingModelId, storyTarget])

  const { targetProbes, probeTarget } = useSwapTargetProbes(
    storyId,
    candidates,
    providers,
    ensureDimension,
  )

  const preselectModelId = embedderSwapStore.useSwap((s) =>
    s.dialog?.storyId === storyId ? s.dialog.preselectModelId : undefined,
  )
  const initialTargetKey = useMemo(() => {
    if (preselectModelId == null) return undefined
    const matches = candidates.filter((c) => c.target.modelId === preselectModelId && !c.isCurrent)
    const appDefaultKey = embeddingTargetKey({
      modelId: preselectModelId,
      backend: appEmbeddingBackend ?? 'local',
      providerId: appEmbeddingProviderId,
    })
    // The app default seats on its exact target or not at all: its other backend's copy
    // shares the label, and a provider copy would re-index the story off-device. A local
    // default waits for its own row; if that never lands, the pick list shows each source.
    const candidate =
      preselectModelId === appEmbeddingModelId
        ? matches.find((c) => embeddingTargetKey(c.target) === appDefaultKey)
        : matches[0]
    return candidate == null ? undefined : embeddingTargetKey(candidate.target)
  }, [
    candidates,
    preselectModelId,
    appEmbeddingModelId,
    appEmbeddingBackend,
    appEmbeddingProviderId,
  ])

  const {
    report: reportEngineFailure,
    resume: handleResume,
    cancelSwap: handleCancelSwap,
  } = useSwapResumeActions(storyId)

  // Re-index now is ungated, and a dimension the gate saw can be wiped before a commit.
  const ensureTargetDimension = useCallback(
    async (target: EmbeddingTarget): Promise<'ready' | 'stale'> => {
      if (target.backend !== 'provider' || target.providerId == null) return 'ready'
      let result: ProviderEmbeddingDimResult
      try {
        result = await ensureDimension({
          providerId: target.providerId,
          modelId: target.modelId,
        })
      } catch (error) {
        if (!(error instanceof AppSettingsStaleStoreError)) throw error
        // As in the gate: the dimension landed, so this is C2's "saved, but stale".
        toast.warning(t('settings:save.stale'))
        return 'stale'
      }
      if (result.ok) return 'ready'
      // init toasts as the embedder failing to start; the other kinds as a failed action.
      throw result.kind === 'init'
        ? new EmbedderInitError(result.message)
        : new Error(result.message)
    },
    [ensureDimension],
  )

  const openReindexConfirm = useCallback(() => {
    if (reindexBlocked) return
    setReindexRowCount(null)
    setReindexConfirmOpen(true)
    // Fetched on open, not on mount: the shell mounts this panel with every tab, and the count
    // only matters once the user reaches for the button.
    void countStoryEmbeddableRows(storyId, ctx).then(setReindexRowCount)
  }, [storyId, reindexBlocked])

  const handleReindexNow = useCallback(async () => {
    if (reindexBlocked) return
    setReindexConfirmOpen(false)
    try {
      await ensureTargetDimension(storyTarget)
      await reindexNow(storyId)
    } catch (error) {
      reportEngineFailure('reindex_now', error)
      // The engine's live check read the disk, so the listing the banner reads may be behind it.
      if (error instanceof SwapConfigError) rescanInstalled()
    } finally {
      void refreshEmbeddingStatus(storyId)
    }
  }, [
    storyId,
    storyTarget,
    reportEngineFailure,
    ensureTargetDimension,
    reindexBlocked,
    reindexNow,
    rescanInstalled,
  ])

  const handleCancelProgress = useCallback(() => {
    embedderSwapStore.requestCancel(storyId)
  }, [storyId])

  const handleReindexTarget = useCallback(
    async (target: EmbeddingTarget) => {
      if (disabled) return
      embedderSwapStore.closeDialog()
      try {
        await ensureTargetDimension(target)
        await startSwap(storyId, target)
      } catch (error) {
        reportEngineFailure('swap_start', error)
        if (error instanceof SwapConfigError) rescanInstalled()
      } finally {
        void refreshEmbeddingStatus(storyId)
      }
    },
    [storyId, reportEngineFailure, ensureTargetDimension, disabled, startSwap, rescanInstalled],
  )

  const handleKeep = useCallback(() => {
    embedderSwapStore.closeDialog()
    // retrieval.md → Keep on the current model: what's declined is the app default, not this pick.
    if (appEmbeddingModelId == null || appEmbeddingModelId.trim() === '') return
    if (settings.embedding_upgrade_declined === appEmbeddingModelId) return
    void declineUpgrade(storyId, appEmbeddingModelId)
      .then((result) => {
        if (result.status === 'rejected') toast.error(t('storySettings:upgrade.keepFailed'))
      })
      .catch((error: unknown) => {
        // The write landed in both cases; "that didn't work" would be false.
        const stale = error instanceof StorySettingsStaleStoreError
        const unreadable = error instanceof StorySettingsUnreadableError
        if (stale || unreadable) {
          logger.error('embedder.decline_upgrade_failed', {
            storyId,
            stale,
            unreadable,
            error: messageOf(error),
          })
          toast.error(t(stale ? 'storySettings:save.stale' : 'storySettings:save.unreadable'))
          return
        }
        reportEngineFailure('decline_upgrade', error)
      })
  }, [
    storyId,
    appEmbeddingModelId,
    settings.embedding_upgrade_declined,
    declineUpgrade,
    reportEngineFailure,
  ])

  const handleRelabel = useCallback(
    async (target: EmbeddingTarget) => {
      if (disabled) return
      embedderSwapStore.closeDialog()
      try {
        // Relabel's dimension guard reads the target's dim from the store, which a stale one lacks.
        if ((await ensureTargetDimension(target)) === 'stale') return
        await relabel(storyId, target)
      } catch (error) {
        if (error instanceof RelabelBlockedError)
          toast.info(t('storySettings:memory.relabelBlocked'))
        else if (error instanceof RelabelDimMismatchError)
          toast.error(t('storySettings:memory.relabelDimMismatch'))
        else reportEngineFailure('relabel', error)
      } finally {
        void refreshEmbeddingStatus(storyId)
      }
    },
    [storyId, reportEngineFailure, ensureTargetDimension, disabled, relabel],
  )

  const handleDismissDialog = useCallback(() => {
    embedderSwapStore.closeDialog()
  }, [])

  return (
    <View testID="memory-panel" className="gap-4">
      <Heading level={3}>{t('storySettings:memory.heading')}</Heading>

      <EmbedderDisplayFields display={display} />

      {/* Mounted before a banner shows, so its lines are announced. Empty, it cancels the gap. */}
      <View
        role="status"
        aria-live="polite"
        // Android may flatten a layout-only view away, and its live region with it.
        collapsable={false}
        className={cn(banner == null && '-mt-4')}
      >
        {banner != null ? (
          <View testID="embedder-status" className="gap-1 rounded-md border border-warning p-3">
            <Text size="sm" className="font-medium">
              {banner.headline}
            </Text>
            {banner.reason != null ? (
              <Text size="sm" variant="secondary">
                {banner.reason}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <View className="flex-row flex-wrap gap-2">
        <Button
          disabled={switchState.disabled}
          disabledReason={switchState.disabledReason}
          onPress={() => {
            if (!switchState.disabled) openEmbedderSwapDialog(storyId)
          }}
        >
          <Text>{t('storySettings:memory.switchEmbedder')}</Text>
        </Button>
        <Button
          testID="reindex-now"
          variant="secondary"
          disabled={reindexState.disabled}
          disabledReason={reindexState.disabledReason}
          onPress={openReindexConfirm}
        >
          <Text>{t('storySettings:memory.reindexNow')}</Text>
        </Button>
      </View>

      <ReindexConfirmDialog
        open={reindexConfirmOpen}
        onOpenChange={setReindexConfirmOpen}
        rowCount={reindexRowCount}
        modelLabel={display.modelLabel ?? settings.embedding_model_id}
        disabled={reindexState.disabled}
        disabledReason={reindexState.disabledReason}
        onConfirm={() => void handleReindexNow()}
      />

      {progress != null ? (
        <View className="flex-row items-center gap-3">
          <Text size="sm">
            {t('storySettings:memory.reindexing', { done: progress.done, total: progress.total })}
          </Text>
          <Button
            testID="memory-cancel-swap"
            variant="secondary"
            size="sm"
            onPress={handleCancelProgress}
          >
            <Text>{t('storySettings:memory.cancel')}</Text>
          </Button>
        </View>
      ) : null}

      <SwapDialog
        open={dialogOpen}
        candidates={candidates}
        initialTargetKey={initialTargetKey}
        targetProbes={targetProbes}
        onTargetSelected={probeTarget}
        onReindex={(target) => void handleReindexTarget(target)}
        onKeep={handleKeep}
        onRelabel={(target) => void handleRelabel(target)}
        onDismiss={handleDismissDialog}
        disabled={disabled}
        disabledReason={disabledReason}
      />

      {resumeOpen ? (
        // Inline, not a modal: the app-level SwapResumeHost owns the prompt. This
        // row is also the only affordance when Story Settings is reached by a cold
        // reload, where there is no open story for the host to key on.
        <View testID="memory-swap-pending" className="gap-2 rounded-md border border-border p-3">
          <Heading level={4} className="font-semibold">
            {t('storySettings:memory.swapPendingTitle')}
          </Heading>
          <Text size="sm" variant="muted">
            {t('storySettings:memory.swapPendingBody', {
              model: settings.embedding_swap_target ?? '',
            })}
          </Text>
          <SwapPreflightNotice preflight={preflight} lastError={lastError} />
          <View className="flex-row gap-2">
            <Button
              testID="memory-swap-pending-resume"
              variant="primary"
              disabled={disabled || preflight.status !== 'resolvable'}
              disabledReason={disabled ? disabledReason : swapResumeDisabledReason(preflight)}
              onPress={handleResume}
            >
              <Text>{t('storySettings:swap.resume')}</Text>
            </Button>
            <Button
              testID="memory-swap-pending-cancel"
              variant="destructive"
              onPress={handleCancelSwap}
            >
              <Text>{t('storySettings:swap.cancelSwap')}</Text>
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  )
}

export type { MemoryPanelProps }
