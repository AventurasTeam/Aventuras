import { storyEmbedderReasonText, type StoryEmbedderHealth } from '@/lib/embedder'
import { t } from '@/lib/i18n'

export type EmbedderBanner = { headline: string; reason: string | null }

/** The status banner: stale rows, or a broken embedder at none; hidden otherwise. */
export function resolveEmbedderBanner(input: {
  staleTotal: number
  health: StoryEmbedderHealth
  modelLabel: string | null
  swapMarkerStored: boolean
  reindexRunning: boolean
  listingFailed: boolean
}): EmbedderBanner | null {
  const { staleTotal, health, modelLabel, listingFailed } = input
  // A staging run's marker reaches the stores only after the engine settles.
  const switchPending = input.swapMarkerStored || input.reindexRunning
  const stale = staleTotal > 0
  if (!stale && health.kind !== 'broken') return null
  const reason = storyEmbedderReasonText(health, { switchPending, listingFailed })
  if (!stale) return { headline: t('storySettings:memory.banner.unavailable'), reason }
  const headline =
    modelLabel === null
      ? t('storySettings:memory.banner.pendingNoModel', { count: staleTotal })
      : t('storySettings:memory.banner.pending', { count: staleTotal, model: modelLabel })
  return { headline, reason }
}

export type EmbedderActionState =
  | { disabled: false; disabledReason: undefined }
  | { disabled: true; disabledReason: string | undefined }
export type EmbedderActionStates = {
  switchEmbedder: EmbedderActionState
  reindexNow: EmbedderActionState
}

const ENABLED: EmbedderActionState = { disabled: false, disabledReason: undefined }

const disabledBy = (reason: string | undefined): EmbedderActionState => ({
  disabled: true,
  disabledReason: reason,
})

/**
 * The first reason wins: generation, a running re-index, a stored switch marker; re-index also
 * stops on a broken embedder, then a loading one (failed-listing copy when the listing failed).
 */
export function resolveEmbedderActionStates(input: {
  generationBlocked: boolean
  generationReason: string | undefined
  reindexRunning: boolean
  swapMarkerStored: boolean
  health: StoryEmbedderHealth
  listingFailed: boolean
}): EmbedderActionStates {
  const shared = sharedBlock(input)
  return {
    switchEmbedder: shared ?? ENABLED,
    reindexNow: shared ?? reindexHealthBlock(input.health, input.listingFailed) ?? ENABLED,
  }
}

function sharedBlock(input: {
  generationBlocked: boolean
  generationReason: string | undefined
  reindexRunning: boolean
  swapMarkerStored: boolean
}): EmbedderActionState | null {
  if (input.generationBlocked) return disabledBy(input.generationReason)
  if (input.reindexRunning) return disabledBy(t('storySettings:memory.busy'))
  if (input.swapMarkerStored) return disabledBy(t('storySettings:memory.swapPending'))
  return null
}

function reindexHealthBlock(
  health: StoryEmbedderHealth,
  listingFailed: boolean,
): EmbedderActionState | null {
  if (health.kind === 'broken') return disabledBy(t('storySettings:memory.reindexBroken'))
  if (health.kind === 'loading') {
    return disabledBy(
      listingFailed
        ? t('storySettings:memory.reindexListingFailed')
        : t('storySettings:memory.reindexChecking'),
    )
  }
  return null
}
