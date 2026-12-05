import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import { ReindexConfirmDialog } from '@/components/embedder/reindex-confirm-dialog'
import { SwapDialog, type SwapCandidate } from '@/components/embedder/swap-dialog'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useInstalledModels, type InstalledModelInfo } from '@/hooks/use-installed-models'
import { useSwapResumeActions } from '@/hooks/use-swap-resume-actions'
import {
  declineEmbeddingUpgrade,
  ensureProviderEmbeddingDim,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type DeclineEmbeddingUpgradeFn,
} from '@/lib/actions'
import {
  db,
  embeddingTargetKey,
  runInTransaction,
  sameEmbeddingTarget,
  type EmbeddingTarget,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  getCatalogEntry,
  providerHasEmbeddingEndpoint,
  providerTypeSupportsEmbedding,
  resolveEmbedderConfig,
} from '@/lib/embedder'
import {
  countStoryEmbeddableRows,
  refreshEmbeddingStatus,
  reindexStoryNow,
  relabelStory,
  RelabelBlockedError,
  RelabelDimMismatchError,
  startStorySwap,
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

const ctx = { db, runInTransaction }

type EnsureEmbeddingDimFn = typeof ensureProviderEmbeddingDim

class TargetNotListedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TargetNotListedError'
  }
}

const declineStoryUpgrade: DeclineEmbeddingUpgradeFn = (storyId, modelId) =>
  declineEmbeddingUpgrade(storyId, modelId, ctx)

// Unresolvable-config reasons the memory tab can explain (see resolveEmbedderConfig);
// 'no-model' and 'unknown-local-model' both read as "the model is gone" to the user.
const REASON_KEY = {
  'no-model': 'modelMissing',
  'no-provider': 'providerUnconfigured',
  'unknown-local-model': 'modelMissing',
} as const

type MemoryPanelProps = {
  storyId: string
  settings: StorySettings
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
  /** Injectable seam for stories/tests — defaults to lib/actions' declineEmbeddingUpgrade. */
  declineUpgrade?: DeclineEmbeddingUpgradeFn
  /** Injectable seam for stories/tests — defaults to lib/actions' ensureProviderEmbeddingDim. */
  ensureDimension?: EnsureEmbeddingDimFn
  disabled?: boolean
  disabledReason?: string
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
  ensureDimension = ensureProviderEmbeddingDim,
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

  const { installed } = useInstalledModels(listInstalled)
  const appEmbeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const appEmbeddingModelId = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const appEmbeddingBackend = appSettingsStore.useAppSettings(
    (s) => s.defaultStorySettings.embeddingBackend,
  )
  const providers = appSettingsStore.useAppSettings((s) => s.providers)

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

    const local = (installed ?? []).map((model) =>
      candidate(
        { modelId: model.id, backend: 'local' },
        getCatalogEntry(model.id)?.displayName ?? model.id,
        t('storySettings:swap.sourceLocal'),
      ),
    )
    const provider = providers.find((p) => p.id === appEmbeddingProviderId)
    const providerUsable =
      provider != null &&
      appEmbeddingModelId != null &&
      appEmbeddingModelId.trim() !== '' &&
      providerTypeSupportsEmbedding(provider.type) &&
      providerHasEmbeddingEndpoint(provider)
    if (!providerUsable) return local

    // Deliberately NOT de-duplicated by model id: a model installed locally and
    // also served by the provider is two embedders the user can choose between.
    return [
      ...local,
      candidate(
        { modelId: appEmbeddingModelId, backend: 'provider', providerId: appEmbeddingProviderId },
        appEmbeddingModelId,
        provider.displayName,
      ),
    ]
  }, [installed, providers, appEmbeddingProviderId, appEmbeddingModelId, storyTarget])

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

  const reasonLine = useMemo(() => {
    // resolveEmbedderConfig reads `settings` (the panel's own prop) directly rather
    // than storiesStore, so this reflects exactly what the panel is showing — no
    // dependency on a second, possibly-unsynced global read.
    const resolution = resolveEmbedderConfig(settings, {
      embeddingModelId: appEmbeddingModelId,
      embeddingProviderId: appEmbeddingProviderId,
      defaultStorySettings: {},
    })
    if (!resolution.ok) return t(`storySettings:memory.reason.${REASON_KEY[resolution.reason]}`)
    return staleTotal > 0 ? t('storySettings:memory.reason.retrying') : null
  }, [settings, appEmbeddingModelId, appEmbeddingProviderId, staleTotal])

  const {
    report: reportEngineFailure,
    resume: handleResume,
    cancelSwap: handleCancelSwap,
  } = useSwapResumeActions(storyId)

  const pickedTargetKeyRef = useRef<string | null>(null)
  const [pickedNotListed, setPickedNotListed] = useState(false)

  // On close only: the pre-seat picks from SwapDialog's own open effect, which runs before this one.
  useEffect(() => {
    if (dialogOpen) return
    pickedTargetKeyRef.current = null
    setPickedNotListed(false)
  }, [dialogOpen])

  const probeTargetDimension = useCallback(
    async (target: EmbeddingTarget) => {
      if (target.backend !== 'provider' || target.providerId == null) return null
      return ensureDimension({ providerId: target.providerId, modelId: target.modelId }, ctx)
    },
    [ensureDimension],
  )

  const ensureTargetDimension = useCallback(
    async (target: EmbeddingTarget) => {
      const result = await probeTargetDimension(target)
      if (result == null || result.ok) return
      throw result.kind === 'not-listed'
        ? new TargetNotListedError(result.message)
        : new Error(result.message)
    },
    [probeTargetDimension],
  )

  const reportActionFailure = useCallback(
    (op: string, error: unknown) => {
      if (error instanceof TargetNotListedError) {
        toast.error(t('storySettings:swap.targetNotListed'))
        return
      }
      reportEngineFailure(op, error)
    },
    [reportEngineFailure],
  )

  const handleTargetSelected = useCallback(
    (target: EmbeddingTarget) => {
      if (disabled) return
      const key = embeddingTargetKey(target)
      pickedTargetKeyRef.current = key
      setPickedNotListed(false)
      const logFailure = (error: string) =>
        logger.warn('embedder.swap_target_dim_probe_failed', {
          storyId,
          modelId: target.modelId,
          error,
        })
      void probeTargetDimension(target)
        .then((result) => {
          if (result == null || result.ok) return
          logFailure(result.message)
          // A slow probe for an earlier pick must not label the current one.
          if (result.kind === 'not-listed' && pickedTargetKeyRef.current === key) {
            setPickedNotListed(true)
          }
        })
        .catch((error: unknown) => logFailure(messageOf(error)))
    },
    [storyId, probeTargetDimension, disabled],
  )

  const openReindexConfirm = useCallback(() => {
    if (disabled) return
    setReindexRowCount(null)
    setReindexConfirmOpen(true)
    // Fetched on open rather than on mount: the panel renders on every Memory
    // tab visit, and the count only matters once the user reaches for the button.
    void countStoryEmbeddableRows(storyId, ctx).then(setReindexRowCount)
  }, [storyId, disabled])

  const handleReindexNow = useCallback(async () => {
    if (disabled) return
    setReindexConfirmOpen(false)
    try {
      await ensureTargetDimension(storyTarget)
      await reindexStoryNow(storyId, ctx)
    } catch (error) {
      reportActionFailure('reindex_now', error)
    } finally {
      void refreshEmbeddingStatus(storyId)
    }
  }, [storyId, storyTarget, reportActionFailure, ensureTargetDimension, disabled])

  const handleCancelProgress = useCallback(() => {
    embedderSwapStore.requestCancel(storyId)
  }, [storyId])

  const handleReindexTarget = useCallback(
    async (target: EmbeddingTarget) => {
      if (disabled) return
      embedderSwapStore.closeDialog()
      try {
        await ensureTargetDimension(target)
        await startStorySwap(storyId, target, ctx)
      } catch (error) {
        reportActionFailure('swap_start', error)
      } finally {
        void refreshEmbeddingStatus(storyId)
      }
    },
    [storyId, reportActionFailure, ensureTargetDimension, disabled],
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
        await ensureTargetDimension(target)
        await relabelStory(storyId, target, ctx)
      } catch (error) {
        if (error instanceof RelabelBlockedError)
          toast.info(t('storySettings:memory.relabelBlocked'))
        else if (error instanceof RelabelDimMismatchError)
          toast.error(t('storySettings:memory.relabelDimMismatch'))
        else reportActionFailure('relabel', error)
      } finally {
        void refreshEmbeddingStatus(storyId)
      }
    },
    [storyId, reportActionFailure, ensureTargetDimension, disabled],
  )

  const handleDismissDialog = useCallback(() => {
    embedderSwapStore.closeDialog()
  }, [])

  const resumeOpen = settings.embedding_swap_target != null && progress == null

  return (
    <View testID="memory-panel" className="gap-4">
      <Heading level={3}>{t('storySettings:memory.heading')}</Heading>
      <Text>{t('storySettings:memory.staleCount', { count: staleTotal })}</Text>
      {reasonLine != null ? (
        <Text size="sm" variant="muted">
          {reasonLine}
        </Text>
      ) : null}
      <Text size="sm" variant="muted">
        {t('storySettings:memory.currentModel', { model: settings.embedding_model_id })}
      </Text>

      <View className="gap-1">
        <Button
          disabled={disabled || settings.embedding_swap_target != null || progress != null}
          disabledReason={disabled ? disabledReason : undefined}
          onPress={() => {
            if (!disabled) openEmbedderSwapDialog(storyId)
          }}
        >
          <Text>{t('storySettings:memory.switchEmbedder')}</Text>
        </Button>
        {settings.embedding_swap_target != null ? (
          <Text size="xs" variant="muted">
            {t('storySettings:memory.swapPending')}
          </Text>
        ) : null}
      </View>

      <Button
        testID="reindex-now"
        variant="secondary"
        disabled={disabled || settings.embedding_swap_target != null || progress != null}
        disabledReason={disabled ? disabledReason : undefined}
        onPress={openReindexConfirm}
      >
        <Text>{t('storySettings:memory.reindexNow')}</Text>
      </Button>

      <ReindexConfirmDialog
        open={reindexConfirmOpen}
        onOpenChange={setReindexConfirmOpen}
        rowCount={reindexRowCount}
        modelLabel={settings.embedding_model_id}
        disabled={disabled}
        disabledReason={disabledReason}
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
        onTargetSelected={handleTargetSelected}
        targetNote={pickedNotListed ? t('storySettings:swap.targetNotListed') : undefined}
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
          <View className="flex-row gap-2">
            <Button
              testID="memory-swap-pending-resume"
              variant="primary"
              disabled={disabled}
              disabledReason={disabledReason}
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
