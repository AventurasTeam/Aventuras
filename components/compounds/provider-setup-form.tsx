import { useState, type ReactElement } from 'react'
import { View } from 'react-native'

import {
  ProviderModelPicker,
  type ModelRef,
  type ProviderSource,
} from '@/components/compounds/provider-model-picker'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { addCustomModelId, quickWireModel } from '@/lib/actions'
import { db, runInTransaction, type ProviderInstance } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

export type ProviderSetupFormProps = {
  /** Defaults to `quickWireModel(ref, { db, runInTransaction })`. */
  onQuickWire?: (ref: ModelRef) => Promise<void>
  /** Defaults to `addCustomModelId(ref.providerId, ref.modelId, { db, runInTransaction })`. */
  onAddCustom?: (ref: ModelRef) => Promise<void>
}

const ctx = { db, runInTransaction }

function wireStored(ref: ModelRef): Promise<void> {
  return quickWireModel(ref, ctx)
}

function addStoredCustom(ref: ModelRef): Promise<void> {
  return addCustomModelId(ref.providerId, ref.modelId, ctx)
}

// A custom id the fetched list also names is stored in both lists; the picker shows it once.
function providerSource(provider: ProviderInstance): ProviderSource {
  const ids = new Set([
    ...(provider.cachedModels ?? []).map((model) => model.id),
    ...(provider.customModelIds ?? []),
  ])
  return {
    id: provider.id,
    name: provider.displayName,
    models: Array.from(ids, (id) => ({ id })),
  }
}

export function ProviderSetupForm({
  onQuickWire = wireStored,
  onAddCustom = addStoredCustom,
}: ProviderSetupFormProps): ReactElement {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const defaultModel = appSettingsStore.useAppSettings(
    (s) => s.profiles.find((p) => p.kind === 'narrative')?.modelRef ?? null,
  )

  const [picked, setPicked] = useState<ModelRef | null>(defaultModel)
  const [wired, setWired] = useState(false)

  const quickWire = async () => {
    if (picked === null) return
    setWired(false)
    try {
      await onQuickWire(picked)
      setWired(true)
    } catch (e) {
      logger.error('provider.setup_quick_wire_failed', {
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  const addCustom = async (ref: ModelRef) => {
    try {
      await onAddCustom(ref)
    } catch (e) {
      logger.error('provider.setup_add_custom_failed', {
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  return (
    <View className="gap-4">
      <Text variant="muted">{t('settings:providers.intro')}</Text>

      <View className="gap-1">
        <Text>{t('settings:providers.modelLabel')}</Text>
        <ProviderModelPicker
          value={picked}
          onChange={(next) => {
            setPicked(next)
            setWired(false)
          }}
          placeholder={t('settings:providers.modelPlaceholder')}
          providers={providers.map(providerSource)}
          favorites={[]}
          onFavoriteToggle={() => {}}
          onAddCustom={(ref) => void addCustom(ref)}
        />
      </View>

      <Button disabled={picked === null} onPress={() => void quickWire()}>
        <Text>{t('settings:providers.quickWire')}</Text>
      </Button>
      {wired ? <Text className="text-success">{t('settings:providers.quickWired')}</Text> : null}
    </View>
  )
}
