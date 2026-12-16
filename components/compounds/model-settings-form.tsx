import type { ReactElement, ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { Slider } from '@/components/ui/slider'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import {
  generationWindow,
  ownerFieldsOf,
  resolveModelCapabilities,
  temperatureMaxOf,
  temperatureSendOf,
  type ModelSettingsOwner,
  type TemperatureSend,
} from '@/lib/ai'
import type { ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { FormRow } from './form-row'
import { useModelListWrites } from './model-list-writes'
import type { ModelSettingsDraft } from './model-settings-draft'
import { ProviderModelPicker, type ModelRef } from './provider-model-picker'
import { providerFavorites, providerSources } from './provider-model-picker-sources'

export type ModelSettingsFormProps = {
  owner: ModelSettingsOwner
  value: ModelSettingsDraft
  onChange: (next: ModelSettingsDraft) => void
  onSetWindow?: (ref: ModelRef) => void
  /** Wraps every field below the model field; default renders them as they are. */
  settingsWrapper?: (fields: ReactNode) => ReactNode
  disabled?: boolean
  disabledReason?: string
  /** Prefix for the form's test ids (`<testID>-model`, `<testID>-temperature`, …). */
  testID?: string
}

type DraftSettings = ModelSettingsDraft['settings']

const TEMPERATURE_STEP = 0.05
const MAX_OUTPUT = { min: 256, max: 32_768, step: 256 } as const
const TIMEOUT = { min: 5, max: 300, step: 5 } as const

const AS_THEY_ARE = (fields: ReactNode): ReactNode => fields

function withSetting<K extends keyof DraftSettings>(
  settings: DraftSettings,
  key: K,
  next: DraftSettings[K],
): DraftSettings {
  const copy = { ...settings }
  // Unset drops the key, so the patch removes it: a key holding undefined would read as set.
  if (next === undefined) delete copy[key]
  else copy[key] = next
  return copy
}

function isFavorite(providers: readonly ProviderInstance[], ref: ModelRef): boolean {
  const provider = providers.find((candidate) => candidate.id === ref.providerId)
  return provider?.favoriteModelIds.includes(ref.modelId) ?? false
}

function isNarrativeOwner(owner: ModelSettingsOwner): boolean {
  return (
    owner.kind === 'narrative-profile' ||
    (owner.kind === 'override' && owner.target === 'narrative')
  )
}

function temperatureNote(
  send: TemperatureSend,
  cap: { max: number; value: number } | null,
): string | undefined {
  if (send === 'dropped') return t('modelSettings.temperature.notSent')
  if (send === 'dropped-while-reasoning')
    return t('modelSettings.temperature.notSentWhileReasoning')
  return cap === null ? undefined : t('modelSettings.temperature.capHint', cap)
}

function Note({ children }: { children: string }): ReactElement {
  return (
    <Text size="xs" variant="muted">
      {children}
    </Text>
  )
}

function WindowLine({
  providers,
  model,
  onSetWindow,
  testID,
}: {
  providers: readonly ProviderInstance[]
  model: ModelRef
  onSetWindow?: (ref: ModelRef) => void
  testID?: string
}): ReactElement {
  const isPhone = useTier() === 'phone'
  const figure = generationWindow(providers, model.providerId, model.modelId)
  const text =
    figure.source === 'unknown'
      ? t('modelSettings.window.unknown')
      : t('modelSettings.window.known', {
          tokens: figure.tokens,
          source: t(`contextWindowSource.${figure.source}`),
        })
  const linkLabel = t('modelSettings.window.setWindow')
  return (
    <View testID={testID} className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
      <Note>{text}</Note>
      {onSetWindow !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={linkLabel}
          onPress={() => onSetWindow(model)}
          hitSlop={8}
          className={cn(
            isPhone && 'min-h-touch justify-center',
            Platform.select({
              web: 'cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
            }),
          )}
        >
          <Text size="xs" className="font-medium text-accent underline">
            {linkLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** model-settings.md → Fields: the fields its owner shows, over a draft the host holds and wraps. */
export function ModelSettingsForm({
  owner,
  value,
  onChange,
  onSetWindow,
  settingsWrapper = AS_THEY_ARE,
  disabled = false,
  disabledReason,
  testID,
}: ModelSettingsFormProps): ReactElement {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const writes = useModelListWrites()
  const { model, settings } = value
  const shown = ownerFieldsOf(owner)
  const provider =
    model === null ? undefined : providers.find((candidate) => candidate.id === model.providerId)
  const capabilities =
    model === null
      ? undefined
      : resolveModelCapabilities(model.providerId, model.modelId, providers)
  const idOf = (part: string): string | undefined =>
    testID === undefined ? undefined : `${testID}-${part}`
  const setSetting = <K extends keyof DraftSettings>(key: K, next: DraftSettings[K]) =>
    onChange({ ...value, settings: withSetting(settings, key, next) })

  const temperatureMax = temperatureMaxOf(provider?.type)
  // As the wire sends it: a model flagged off gets no level whatever is stored (buildCallSettings).
  const sentReasoning = capabilities?.reasoning === false ? undefined : settings.reasoning
  const temperatureSend: TemperatureSend =
    model === null || provider === undefined
      ? 'sent'
      : temperatureSendOf(provider.type, model.modelId, sentReasoning)
  const cap =
    temperatureSend === 'sent' &&
    settings.temperature !== undefined &&
    settings.temperature > temperatureMax
      ? { max: temperatureMax, value: settings.temperature }
      : null
  const temperatureLine = temperatureNote(temperatureSend, cap)
  const temperatureOff = temperatureSend !== 'sent'

  const fields = (
    <View className="gap-4">
      {shown.includes('temperature') ? (
        <FormRow label={t('modelSettings.temperature.label')}>
          <View testID={idOf('temperature')} className="gap-1">
            <Slider
              value={settings.temperature}
              onValueChange={(next) => setSetting('temperature', next)}
              min={0}
              max={temperatureMax}
              step={TEMPERATURE_STEP}
              placeholder={t('modelSettings.temperature.placeholder')}
              label={t('modelSettings.temperature.label')}
              disabled={disabled || temperatureOff}
              disabledReason={
                disabled ? disabledReason : temperatureOff ? temperatureLine : undefined
              }
            />
            {temperatureLine !== undefined ? <Note>{temperatureLine}</Note> : null}
          </View>
        </FormRow>
      ) : null}
      {shown.includes('maxOutput') ? (
        <FormRow
          label={t('modelSettings.maxOutput.label')}
          hint={t('modelSettings.maxOutput.hint')}
        >
          <View className="gap-1">
            <View testID={idOf('maxOutput')}>
              <Slider
                value={settings.maxOutput}
                onValueChange={(next) => setSetting('maxOutput', next)}
                min={MAX_OUTPUT.min}
                max={MAX_OUTPUT.max}
                step={MAX_OUTPUT.step}
                allowPastRange
                placeholder={t('modelSettings.maxOutput.placeholder')}
                label={t('modelSettings.maxOutput.label')}
                disabled={disabled}
                disabledReason={disabledReason}
              />
            </View>
            {model !== null && provider !== undefined ? (
              <WindowLine
                providers={providers}
                model={model}
                onSetWindow={onSetWindow}
                testID={idOf('window')}
              />
            ) : null}
          </View>
        </FormRow>
      ) : null}
      {shown.includes('timeout') ? (
        <FormRow label={t('modelSettings.timeout.label')} hint={t('modelSettings.timeout.hint')}>
          <View testID={idOf('timeout')}>
            <Slider
              value={settings.timeout}
              onValueChange={(next) => setSetting('timeout', next)}
              min={TIMEOUT.min}
              max={TIMEOUT.max}
              step={TIMEOUT.step}
              allowPastRange
              placeholder={t(
                isNarrativeOwner(owner)
                  ? 'modelSettings.timeout.placeholderNarrative'
                  : 'modelSettings.timeout.placeholderAgent',
              )}
              label={t('modelSettings.timeout.label')}
              disabled={disabled}
              disabledReason={disabledReason}
            />
          </View>
        </FormRow>
      ) : null}
    </View>
  )

  return (
    <View className="gap-4">
      <FormRow label={t('modelSettings.model.label')}>
        <View testID={idOf('model')}>
          <ProviderModelPicker
            value={model}
            onChange={(next) => onChange({ ...value, model: next })}
            placeholder={t('modelSettings.model.placeholder')}
            providers={providerSources(providers)}
            favorites={providerFavorites(providers)}
            onFavoriteToggle={(ref) => writes.toggleFavorite(ref, !isFavorite(providers, ref))}
            onAddCustom={(ref) => {
              onChange({ ...value, model: ref })
              writes.addCustom(ref)
            }}
            disabled={disabled}
            disabledReason={disabledReason}
          />
        </View>
      </FormRow>
      {settingsWrapper(fields)}
    </View>
  )
}
