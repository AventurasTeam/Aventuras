import { useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Select, type SelectOption } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Text } from '@/components/ui/text'
import { TextLink } from '@/components/ui/text-link'
import { Textarea } from '@/components/ui/textarea'
import { useTier } from '@/hooks/use-tier'
import {
  droppedCustomJsonPaths,
  generationWindow,
  ownerFieldsOf,
  REASONING_LEVELS,
  reasoningCapabilityOf,
  RESERVED_CUSTOM_JSON_PATHS,
  resolveModelCapabilities,
  temperatureMaxOf,
  temperatureSendOf,
  type ModelSettingsOwner,
  type ReasoningLevel,
  type TemperatureSend,
} from '@/lib/ai'
import type { ModelSettings, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { Disclosure } from './disclosure'
import { FormRow } from './form-row'
import { useModelListWrites } from './model-list-writes'
import {
  parseDraft,
  type ModelSettingsDraft,
  type ModelSettingsDraftField,
} from './model-settings-draft'
import { ProviderModelPicker, type ModelRef } from './provider-model-picker'
import { providerFavorites, providerSources } from './provider-model-picker-sources'

export type ModelSettingsFormProps = {
  owner: ModelSettingsOwner
  value: ModelSettingsDraft
  /** The draft with one field changed, and which: a host that holds single fields takes that one. */
  onChange: (next: ModelSettingsDraft, field: ModelSettingsDraftField) => void
  onSetWindow?: (ref: ModelRef) => void
  /** The picker's trigger text with no model; default `No model selected`. */
  placeholder?: string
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
  reasoningIsOff: boolean,
  cap: { max: number; value: number } | null,
): string | undefined {
  if (send === 'dropped') return t('modelSettings.temperature.notSent')
  // A model flagged off gets no level, so "set reasoning to None" is advice the row can't take.
  if (send === 'dropped-while-reasoning') {
    return t(
      reasoningIsOff
        ? 'modelSettings.temperature.notSent'
        : 'modelSettings.temperature.notSentWhileReasoning',
    )
  }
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
        <TextLink
          label={linkLabel}
          onPress={() => onSetWindow(model)}
          size="xs"
          textClassName="font-medium"
          hitSlop={8}
        />
      ) : null}
    </View>
  )
}

// Select reads '' as its placeholder, so unset needs a value of its own.
const PROVIDER_DEFAULT = 'provider-default'

const INVALID_COPY = {
  unparseable: 'modelSettings.customJson.invalid.unparseable',
  'not-object': 'modelSettings.customJson.invalid.notObject',
} as const

function reasoningOptions(): SelectOption[] {
  return [
    { value: PROVIDER_DEFAULT, label: t('modelSettings.reasoning.providerDefault') },
    ...REASONING_LEVELS.map((level) => ({
      value: level,
      label: t(`modelSettings.reasoning.level.${level}`),
    })),
  ]
}

function ReasoningField({
  flag,
  value,
  onChange,
  noneMayFail,
  disabled,
  disabledReason,
  testID,
}: {
  /** The model's resolved `reasoning` flag; undefined when unknown, with no model or no provider. */
  flag: boolean | undefined
  value: ReasoningLevel | undefined
  onChange: (next: ReasoningLevel | undefined) => void
  /** A stored `none` on an id the app treats as always reasoning. */
  noneMayFail: boolean
  disabled: boolean
  disabledReason?: string
  testID?: string
}): ReactElement {
  const label = t('modelSettings.reasoning.label')
  if (flag === false) {
    return (
      <FormRow label={label}>
        <View testID={testID} className="gap-1">
          <Text size="sm" variant="secondary">
            {t('modelSettings.reasoning.notSupported')}
          </Text>
          <Note>{t('modelSettings.reasoning.notSent')}</Note>
        </View>
      </FormRow>
    )
  }
  return (
    <FormRow label={label}>
      <View testID={testID} className="gap-1">
        <Select
          mode="dropdown"
          label={label}
          options={reasoningOptions()}
          value={value ?? PROVIDER_DEFAULT}
          onValueChange={(next) => {
            if (next === PROVIDER_DEFAULT) {
              onChange(undefined)
              return
            }
            const level = REASONING_LEVELS.find((candidate) => candidate === next)
            if (level !== undefined) onChange(level)
          }}
          disabled={disabled}
          disabledReason={disabledReason}
        />
        {flag === undefined ? <Note>{t('modelSettings.reasoning.unavailable')}</Note> : null}
        {noneMayFail ? <Note>{t('modelSettings.reasoning.noneMayFail')}</Note> : null}
      </View>
    </FormRow>
  )
}

function StructuredOutputField({
  value,
  flag,
  onChange,
  disabled,
  disabledReason,
  testID,
}: {
  value: ModelSettings['structuredOutput']
  /** The model's resolved `structuredOutput` flag. */
  flag: boolean | undefined
  onChange: (next: 'auto' | 'force-on') => void
  disabled: boolean
  disabledReason?: string
  testID?: string
}): ReactElement {
  const label = t('modelSettings.structuredOutput.label')
  return (
    <FormRow label={label}>
      <View testID={testID} className="gap-1">
        <Select
          mode="segment"
          label={label}
          options={[
            { value: 'auto', label: t('modelSettings.structuredOutput.inPrompt') },
            { value: 'force-on', label: t('modelSettings.structuredOutput.native') },
          ]}
          value={value === 'force-on' ? 'force-on' : 'auto'}
          onValueChange={(next) => onChange(next === 'force-on' ? 'force-on' : 'auto')}
          disabled={disabled}
          disabledReason={disabledReason}
        />
        {value === 'force-on' && flag === false ? (
          <Note>{t('modelSettings.structuredOutput.sentAnyway')}</Note>
        ) : null}
      </View>
    </FormRow>
  )
}

function CloseShapeFields({
  conversation,
  tools,
  noted,
  onConversationChange,
  onToolsChange,
  disabled,
  disabledReason,
  idOf,
}: {
  conversation: ModelSettings['closeConversation']
  tools: ModelSettings['closeTools']
  /** Say that no other agent reads them: an agent profile can serve any. */
  noted: boolean
  onConversationChange: (next: 'split' | 'single') => void
  onToolsChange: (next: 'separate' | 'shared') => void
  disabled: boolean
  disabledReason?: string
  idOf: (part: string) => string | undefined
}): ReactElement {
  const label = t('modelSettings.close.label')
  const conversationLabel = t('modelSettings.close.conversation.label')
  const toolsLabel = t('modelSettings.close.tools.label')
  const single = conversation === 'single'
  const underSingle = single ? t('modelSettings.close.tools.underSingle') : undefined
  // What a close runs, not what is stored: the stored value has to survive a trip through `single`.
  const shownTools = single || tools === 'shared' ? 'shared' : 'separate'
  return (
    // Named so a screen reader hears what "Conversation" and "Tools" belong to.
    <View
      role="group"
      aria-label={label}
      testID={idOf('closeShape')}
      className="gap-3 border-t border-border pt-3"
    >
      <View className="gap-0.5">
        <Text size="sm" className="font-semibold">
          {label}
        </Text>
        {noted ? (
          <Text size="xs" variant="muted" testID={idOf('closeNote')}>
            {t('modelSettings.close.agentNote')}
          </Text>
        ) : null}
      </View>
      <FormRow label={conversationLabel} hint={t('modelSettings.close.conversation.hint')}>
        <View testID={idOf('closeConversation')}>
          <Select
            mode="segment"
            label={conversationLabel}
            options={[
              { value: 'split', label: t('modelSettings.close.conversation.split') },
              { value: 'single', label: t('modelSettings.close.conversation.single') },
            ]}
            value={single ? 'single' : 'split'}
            onValueChange={(next) => onConversationChange(next === 'single' ? 'single' : 'split')}
            disabled={disabled}
            disabledReason={disabledReason}
          />
        </View>
      </FormRow>
      <FormRow label={toolsLabel} hint={underSingle ?? t('modelSettings.close.tools.hint')}>
        <View testID={idOf('closeTools')}>
          <Select
            mode="segment"
            label={toolsLabel}
            options={[
              { value: 'separate', label: t('modelSettings.close.tools.separate') },
              { value: 'shared', label: t('modelSettings.close.tools.shared') },
            ]}
            value={shownTools}
            onValueChange={(next) => onToolsChange(next === 'shared' ? 'shared' : 'separate')}
            disabled={disabled || single}
            disabledReason={disabled ? disabledReason : underSingle}
          />
        </View>
      </FormRow>
    </View>
  )
}

function CustomJsonField({
  text,
  onChange,
  type,
  parsed,
  invalid,
  disabled,
  disabledReason,
  idOf,
}: {
  text: string
  onChange: (text: string) => void
  /** The drafted model's provider type; undefined with no model, or its provider gone. */
  type: ProviderInstance['type'] | undefined
  /** The text as an object, when it is one. */
  parsed: Readonly<Record<string, unknown>> | undefined
  invalid: 'unparseable' | 'not-object' | undefined
  disabled: boolean
  disabledReason?: string
  idOf: (part: string) => string | undefined
}): ReactElement {
  const isPhone = useTier() === 'phone'
  const [open, setOpen] = useState(false)
  const dropped =
    type === undefined || parsed === undefined ? [] : droppedCustomJsonPaths(type, parsed)
  const summary = text.trim() === '' ? undefined : text.replace(/\s+/g, ' ').trim()
  return (
    <View testID={idOf('customJson')}>
      <Disclosure
        label={t('modelSettings.customJson.label')}
        summary={summary}
        open={open}
        onToggle={() => setOpen(!open)}
        isPhone={isPhone}
      >
        <Text size="xs" variant="muted" testID={idOf('customJsonHelp')}>
          {type === undefined
            ? t('modelSettings.customJson.helpNoModel')
            : t('modelSettings.customJson.help', {
                paths: RESERVED_CUSTOM_JSON_PATHS[type].join(', '),
              })}
        </Text>
        <ReasonTooltip reason={disabled ? disabledReason : undefined}>
          <Textarea
            value={text}
            onChangeText={onChange}
            accessibilityLabel={t('modelSettings.customJson.field')}
            accessibilityHint={disabled ? disabledReason : undefined}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            rows={4}
            editable={!disabled}
            aria-invalid={invalid !== undefined}
            className="font-mono text-xs"
          />
        </ReasonTooltip>
        {invalid !== undefined ? (
          <Text size="xs" className="text-danger" testID={idOf('customJsonInvalid')}>
            {t(INVALID_COPY[invalid])}
          </Text>
        ) : null}
        {dropped.length > 0 ? (
          <Text size="xs" className="text-warning" testID={idOf('customJsonReserved')}>
            {t('modelSettings.customJson.reserved', { paths: dropped.join(', ') })}
          </Text>
        ) : null}
      </Disclosure>
    </View>
  )
}

/** model-settings.md → Fields: the fields its owner shows, over a draft the host holds and wraps. */
export function ModelSettingsForm({
  owner,
  value,
  onChange,
  onSetWindow,
  placeholder,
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
    onChange({ ...value, settings: withSetting(settings, key, next) }, key)

  const temperatureMax = temperatureMaxOf(provider?.type)
  const reasoningFlaggedOff = capabilities?.reasoning === false
  const temperatureSend: TemperatureSend =
    model === null || provider === undefined
      ? 'sent'
      : temperatureSendOf(provider.type, model.modelId, settings.reasoning, capabilities?.reasoning)
  const cap =
    temperatureSend === 'sent' &&
    settings.temperature !== undefined &&
    settings.temperature > temperatureMax
      ? { max: temperatureMax, value: settings.temperature }
      : null
  const temperatureLine = temperatureNote(temperatureSend, reasoningFlaggedOff, cap)
  const temperatureOff = temperatureSend !== 'sent'
  const noneMayFail =
    settings.reasoning === 'none' &&
    model !== null &&
    provider !== undefined &&
    reasoningCapabilityOf(provider.type, model.modelId, capabilities?.reasoning) === 'enforced'

  // The draft's own numbers as `stored` judge none of them, so custom JSON is the only reason left.
  const parsed = parseDraft(value, owner, settings)
  const customJson = parsed.ok ? parsed.value.settings.customJson : undefined
  const customJsonInvalid =
    !parsed.ok && parsed.reason.kind === 'custom-json' ? parsed.reason.detail : undefined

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
                comma="thousands"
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
      {shown.includes('reasoning') ? (
        <ReasoningField
          flag={capabilities?.reasoning}
          value={settings.reasoning}
          onChange={(next) => setSetting('reasoning', next)}
          noneMayFail={noneMayFail}
          disabled={disabled}
          disabledReason={disabledReason}
          testID={idOf('reasoning')}
        />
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
              comma="thousands"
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
      {shown.includes('structuredOutput') ? (
        <StructuredOutputField
          value={settings.structuredOutput}
          flag={capabilities?.structuredOutput}
          onChange={(next) => setSetting('structuredOutput', next)}
          disabled={disabled}
          disabledReason={disabledReason}
          testID={idOf('structuredOutput')}
        />
      ) : null}
      {shown.includes('closeConversation') && shown.includes('closeTools') ? (
        <CloseShapeFields
          conversation={settings.closeConversation}
          tools={settings.closeTools}
          noted={owner.kind === 'agent-profile'}
          onConversationChange={(next) => setSetting('closeConversation', next)}
          onToolsChange={(next) => setSetting('closeTools', next)}
          disabled={disabled}
          disabledReason={disabledReason}
          idOf={idOf}
        />
      ) : null}
      {shown.includes('customJson') ? (
        <CustomJsonField
          text={value.customJsonText}
          onChange={(customJsonText) => onChange({ ...value, customJsonText }, 'customJson')}
          type={provider?.type}
          parsed={customJson}
          invalid={customJsonInvalid}
          disabled={disabled}
          disabledReason={disabledReason}
          idOf={idOf}
        />
      ) : null}
    </View>
  )

  return (
    <View className="gap-4">
      <FormRow label={t('modelSettings.model.label')}>
        <View testID={idOf('model')}>
          <ProviderModelPicker
            value={model}
            onChange={(next) => onChange({ ...value, model: next }, 'model')}
            placeholder={placeholder ?? t('modelSettings.model.placeholder')}
            providers={providerSources(providers)}
            favorites={providerFavorites(providers)}
            onFavoriteToggle={(ref) => writes.toggleFavorite(ref, !isFavorite(providers, ref))}
            onAddCustom={(ref) => {
              onChange({ ...value, model: ref }, 'model')
              writes.addCustom(ref)
            }}
            onRefreshProvider={writes.refreshProvider}
            disabled={disabled}
            disabledReason={disabledReason}
          />
        </View>
      </FormRow>
      {settingsWrapper(fields)}
    </View>
  )
}
