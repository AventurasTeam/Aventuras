import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import { ReindexConfirmDialog } from '@/components/embedder/reindex-confirm-dialog'
import { SwapDialog, type SwapCandidate } from '@/components/embedder/swap-dialog'
import { swapResumeDisabledReason } from '@/components/embedder/swap-preflight-copy'
import { SwapPreflightNotice } from '@/components/embedder/swap-preflight-notice'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import { useSwapPreflight } from '@/hooks/use-swap-preflight'
import {
  reportRejection,
  useSwapResumeActions,
  type EngineActionResult,
} from '@/hooks/use-swap-resume-actions'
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
import {
  db,
  embeddingTargetKey,
  embeddingTargetOf,
  runInTransaction,
  sameEmbeddingTarget,
  storyEmbeddingTarget,
  type EmbeddingTarget,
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
import { toastLandedWrite } from './landed-write-toast'
import { useSwapTargetProbes } from './use-swap-target-probes'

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
  reindexNow?: (storyId: string) => Promise<EngineActionResult>
  /** Injectable seam for stories/tests — defaults to lib/embedder-swap's startStorySwap. */
  startSwap?: (storyId: string, target: EmbeddingTarget) => Promise<EngineActionResult>
  /** Injectable seam for stories/tests — defaults to lib/embedder-swap's relabelStory. */
  relabel?: (storyId: string, target: EmbeddingTarget) => Promise<EngineActionResult>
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

  const { embedding_model_id, embeddingBackend, embedding_provider_id } = settings
  const storyTarget = useMemo(
    () => storyEmbeddingTarget({ embedding_model_id, embeddingBackend, embedding_provider_id }),
    [embedding_model_id, embeddingBackend, embedding_provider_id],
  )

  const candidates = useMemo<SwapCandidate[]>(() => {
    const candidate = (target: EmbeddingTarget, label: string, sourceLabel: string) => ({
      target,
      label,
      sourceLabel,
      // The whole target, not the model id: a story on a provider's copy of a
      // model must still be offered the local copy, which is a different
      // embedder that happens to share a name.
      isCurrent: storyTarget != null && sameEmbeddingTarget(target, storyTarget),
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
        { modelId: appEmbeddingModelId, backend: 'provider', providerId: provider.id },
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
    const appDefault = embeddingTargetOf(
      preselectModelId,
      appEmbeddingBackend ?? 'local',
      appEmbeddingProviderId,
    )
    // The app default seats on its exact target or not at all: its other backend's copy
    // shares the label, and a provider copy would re-index the story off-device. A local
    // default waits for its own row; if that never lands, the pick list shows each source.
    const candidate =
      preselectModelId === appEmbeddingModelId
        ? matches.find((c) => appDefault != null && sameEmbeddingTarget(c.target, appDefault))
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
      if (target.backend !== 'provider') return 'ready'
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
      // A removed provider toasts as the engine's own refusal of one does; init as the embedder
      // failing to start; the other kinds as a failed action.
      if (result.kind === 'provider-removed') {
        throw new SwapConfigError(storyId, { ok: false, reason: 'no-provider' })
      }
      throw result.kind === 'init'
        ? new EmbedderInitError(result.message)
        : new Error(result.message)
    },
    [storyId, ensureDimension],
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
      // A provider story with no provider id has no dimension to ensure; the engine refuses it.
      if (storyTarget != null) await ensureTargetDimension(storyTarget)
      reportRejection(await reindexNow(storyId))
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
        reportRejection(await startSwap(storyId, target))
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
          toastLandedWrite(stale ? 'stale' : 'unreadable')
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
        reportRejection(await relabel(storyId, target))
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
            {progress.kind === 'reindex'
              ? t('storySettings:memory.reindexing', { done: progress.done, total: progress.total })
              : t('storySettings:memory.relabelling')}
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
        localModels={installed !== null ? 'ready' : listingFailed ? 'failed' : 'loading'}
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
