import {
  addCustomModelId,
  addFavoriteModel,
  AppSettingsStaleStoreError,
  removeFavoriteModel,
} from '@/lib/actions'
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
}

// C2: a stale store means the write landed, so it warns and never reads as a failure, or the user
// would add the same id again.
async function runModelListWrite(
  kind: 'toggle-favorite' | 'add-custom-model',
  ref: ModelRef,
  write: () => Promise<void>,
): Promise<void> {
  const fields = { kind, providerId: ref.providerId, modelId: ref.modelId }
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
  toast.error(t('modelSettings.writeFailed'))
}

/** The picker's favourite and custom-id writes: app-level data, written at once, outside any session. */
export function useModelListWrites(): ModelListWrites {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  return {
    toggleFavorite: (ref, on) => {
      if (!providers.some((provider) => provider.id === ref.providerId)) return
      const write = on ? addFavoriteModel : removeFavoriteModel
      void runModelListWrite('toggle-favorite', ref, () => write(ref.providerId, ref.modelId, ctx))
    },
    addCustom: (ref) => {
      const provider = providers.find((candidate) => candidate.id === ref.providerId)
      if (provider === undefined || providerListsModel(provider, ref.modelId)) return
      void runModelListWrite('add-custom-model', ref, () =>
        addCustomModelId(ref.providerId, ref.modelId, ctx),
      )
    },
  }
}
