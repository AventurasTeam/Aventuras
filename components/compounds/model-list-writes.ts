import {
  addCustomModelId,
  addFavoriteModel,
  AppSettingsStaleStoreError,
  refreshProviderCatalog,
  removeFavoriteModel,
} from '@/lib/actions'
import type { CatalogFailure } from '@/lib/ai'
import { db, runInTransaction } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import type { ModelRef } from './provider-model-picker'
import { providerListsModel } from './provider-model-picker-sources'

const ctx = { db, runInTransaction }

export type ModelListWrites = {
  toggleFavorite: (ref: ModelRef, on: boolean) => void
  addCustom: (ref: ModelRef) => void
  /** The stored-provider catalog refresh; settles, toasting a failure by its kind. */
  refreshProvider: (providerId: string) => Promise<void>
}

type WriteFields =
  | { kind: 'toggle-favorite' | 'add-custom-model'; providerId: string; modelId: string }
  | { kind: 'refresh-catalog'; providerId: string }

// C2: a stale store means the write landed, so it warns and never reads as a failure, or the user
// would add the same id again.
async function runModelListWrite(
  fields: WriteFields,
  failedCopy: 'modelSettings.writeFailed' | 'modelSettings.refreshFailed',
  write: () => Promise<void>,
): Promise<void> {
  const outcome = await attempt(write)
  if (outcome.ok) return
  if (outcome.error instanceof AppSettingsStaleStoreError) {
    toast.warning(t('modelSettings.staleWrite'))
    logger.warn('action_layer.app_settings_write_stale', fields)
    return
  }
  logger.error('action_layer.app_settings_write_failed', {
    ...fields,
    error: redactSecretsInText(messageOf(outcome.error)),
  })
  toast.error(t(failedCopy))
}

function refreshFailureText(failure: CatalogFailure): string {
  switch (failure.kind) {
    case 'auth':
      return t('settings:providers.card.refresh.failed.auth')
    case 'http':
      return t('settings:providers.card.refresh.failed.http', { status: failure.status })
    case 'network':
      return t('settings:providers.card.refresh.failed.network')
    case 'timeout':
      return t('settings:providers.card.refresh.failed.timeout')
  }
}

/** The picker's favourite, custom-id and refresh writes: app-level data, written at once, outside any session. */
export function useModelListWrites(): ModelListWrites {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  return {
    toggleFavorite: (ref, on) => {
      if (!providers.some((provider) => provider.id === ref.providerId)) return
      const write = on ? addFavoriteModel : removeFavoriteModel
      void runModelListWrite(
        { kind: 'toggle-favorite', providerId: ref.providerId, modelId: ref.modelId },
        'modelSettings.writeFailed',
        () => write(ref.providerId, ref.modelId, ctx),
      )
    },
    addCustom: (ref) => {
      const provider = providers.find((candidate) => candidate.id === ref.providerId)
      if (provider === undefined || providerListsModel(provider, ref.modelId)) return
      void runModelListWrite(
        { kind: 'add-custom-model', providerId: ref.providerId, modelId: ref.modelId },
        'modelSettings.writeFailed',
        () => addCustomModelId(ref.providerId, ref.modelId, ctx),
      )
    },
    // `superseded` wrote nothing, and whatever replaced the provider's state shows on its own.
    refreshProvider: (providerId) =>
      runModelListWrite(
        { kind: 'refresh-catalog', providerId },
        'modelSettings.refreshFailed',
        async () => {
          const result = await refreshProviderCatalog(providerId, ctx)
          if (!result.ok && result.kind !== 'superseded') toast.error(refreshFailureText(result))
        },
      ),
  }
}
