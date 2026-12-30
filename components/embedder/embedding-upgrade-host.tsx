import { useRouter, type Href } from 'expo-router'
import { useCallback, useState } from 'react'

import { storySettingsTabHref } from '@/components/app-settings/settings-links'
import { toastLandedWrite } from '@/components/story-settings/landed-write-toast'
import {
  useInstalledModelsForOpen,
  type InstalledModelInfo,
  type InstalledModelsState,
} from '@/hooks/use-installed-models'
import {
  declineEmbeddingUpgrade,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type DeclineEmbeddingUpgradeFn,
} from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { resolveEmbedderGate } from '@/lib/embedder'
import {
  dismissUpgradePrompt,
  latchUpgradePrompt,
  UPGRADE_PROMPT_LATCH_INITIAL,
  upgradePromptGate,
  upgradePromptShown,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  currentStoryStore,
  embedderSwapStore,
  openEmbedderSwapDialog,
  recoveryReportStore,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { EmbeddingUpgradeDialog } from './embedding-upgrade-dialog'

const ctx = { db, runInTransaction }

const declineStoryUpgrade: DeclineEmbeddingUpgradeFn = (storyId, declinedModelId) =>
  declineEmbeddingUpgrade(storyId, declinedModelId, ctx)

type EmbeddingUpgradeHostProps = {
  /** Injectable seam for stories/tests — defaults to lib/actions' declineEmbeddingUpgrade. */
  declineUpgrade?: DeclineEmbeddingUpgradeFn
  /** Injectable seam for stories/tests — defaults to expo-router's `router.navigate`. */
  navigate?: (href: Href) => void
  /** Injectable seam for stories/tests — defaults to lib/embedder's listInstalledLocal. */
  listInstalled?: () => Promise<InstalledModelInfo[]>
}

// A provider default's gate never reads the inventory, so a scan still loading or failed
// must neither hold nor close its prompt.
function appDefaultUsable(
  app: Parameters<typeof resolveEmbedderGate>[0],
  inventory: InstalledModelsState,
): boolean | null {
  if ((app.defaultStorySettings.embeddingBackend ?? 'local') === 'provider') {
    return resolveEmbedderGate(app, []).usable
  }
  if (inventory.status === 'loading') return null
  if (inventory.status === 'error') return false
  return resolveEmbedderGate(app, inventory.models).usable
}

/**
 * The ONE mount of the upgrade prompt, beside SwapResumeHost. Reads the gate once per
 * `openStory` (fresh inventory scan), at the first render its verdict is known: a mid-session
 * default change waits for the next open; route hydration is not an open. A swap marker or
 * unacknowledged recovery report at the open drops the prompt, unqueued.
 */
export function EmbeddingUpgradeHost({
  declineUpgrade = declineStoryUpgrade,
  navigate,
  listInstalled,
}: EmbeddingUpgradeHostProps) {
  const storyId = currentStoryStore.useCurrentStory((open) => open?.storyId ?? null)
  const storyModelId = currentStoryStore.useCurrentStory(
    (open) => open?.settings.embedding_model_id ?? null,
  )
  const swapTarget = currentStoryStore.useCurrentStory(
    (open) => open?.settings.embedding_swap_target ?? null,
  )
  const declined = currentStoryStore.useCurrentStory(
    (open) => open?.settings.embedding_upgrade_declined ?? null,
  )
  const openSeq = currentStoryStore.useOpenSeq()
  const appDefault = appSettingsStore.useAppSettings((s) => s.embeddingModelId)
  const embeddingProviderId = appSettingsStore.useAppSettings((s) => s.embeddingProviderId)
  const defaultStorySettings = appSettingsStore.useAppSettings((s) => s.defaultStorySettings)
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const inventory = useInstalledModelsForOpen(openSeq, listInstalled)
  const swapRunning = embedderSwapStore.useSwap(
    (s) => embedderSwapStore.progressFor(s, storyId) != null,
  )
  const deferred = embedderSwapStore.useSwap(
    (s) => storyId != null && s.upgradeDeferred.has(storyId),
  )
  const recoveryActive = recoveryReportStore.useRecoveryReport(
    (s) => s.activeRecoveryReport != null || s.pendingRecoveryReport != null,
  )

  const defaultUsable = appDefaultUsable(
    { embeddingModelId: appDefault, embeddingProviderId, defaultStorySettings, providers },
    inventory,
  )
  const gateOpen = upgradePromptGate({
    storyId,
    storyModelId,
    swapTarget,
    declined,
    appDefault,
    defaultUsable,
    swapRunning,
    deferred,
    recoveryActive,
  })

  const [latch, setLatch] = useState(UPGRADE_PROMPT_LATCH_INITIAL)
  const latched = latchUpgradePrompt(latch, openSeq, gateOpen)
  if (latched !== latch) setLatch(latched)
  const open = upgradePromptShown(latched, openSeq, gateOpen)

  const router = useRouter()

  const onUpgrade = useCallback(() => {
    if (storyId == null || appDefault == null) return
    setLatch(dismissUpgradePrompt)
    const href: Href = storySettingsTabHref(storyId, 'memory')
    // The swap dialog lives in the Memory panel.
    if (navigate != null) navigate(href)
    else router.navigate(href)
    openEmbedderSwapDialog(storyId, appDefault)
  }, [storyId, appDefault, navigate, router, setLatch])

  const onKeep = useCallback(() => {
    if (storyId == null || appDefault == null) return
    setLatch(dismissUpgradePrompt)
    void declineUpgrade(storyId, appDefault)
      .then((result) => {
        if (result.status !== 'rejected') return
        // Nothing was written: treat it as Later, which the toast promises.
        embedderSwapStore.deferUpgrade(storyId)
        toast.error(t('storySettings:upgrade.keepFailed'))
      })
      .catch((error: unknown) => {
        const stale = error instanceof StorySettingsStaleStoreError
        const unreadable = error instanceof StorySettingsUnreadableError
        logger.error('embedder.decline_upgrade_failed', {
          storyId,
          stale,
          unreadable,
          error: messageOf(error),
        })
        // The decline is on disk either way, so deferring would promise a next-open
        // prompt that the recorded decline prevents.
        if (stale || unreadable) {
          toastLandedWrite(stale ? 'stale' : 'unreadable')
          return
        }
        embedderSwapStore.deferUpgrade(storyId)
        toast.error(t('storySettings:upgrade.keepError'))
      })
  }, [storyId, appDefault, declineUpgrade, setLatch])

  const onLater = useCallback(() => {
    if (storyId == null) return
    setLatch(dismissUpgradePrompt)
    embedderSwapStore.deferUpgrade(storyId)
  }, [storyId, setLatch])

  if (storyId == null) return null

  return (
    <EmbeddingUpgradeDialog
      open={open}
      currentModelId={storyModelId ?? ''}
      targetModelId={appDefault ?? ''}
      onUpgrade={onUpgrade}
      onKeep={onKeep}
      onLater={onLater}
    />
  )
}

export type { EmbeddingUpgradeHostProps }
