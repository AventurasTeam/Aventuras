import { useRef, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { ProbeFailureText, type ProbeFailure } from '@/components/embedder/probe-failure-text'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { Text } from '@/components/ui/text'
import { embedGateBody } from '@/components/wizard/embedder-gate-blocked'
import type { CatalogEntry } from '@/lib/ai'
import { EMBEDDER_CATALOG, getCatalogEntry } from '@/lib/embedder'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

import type { EmbedderChoice, EmbedderProbeFailure, Step4Refusal } from './onboarding-machine'

export type EmbedderStepProps = {
  value: EmbedderChoice
  onChange: (choice: EmbedderChoice) => void
  providerModels: readonly CatalogEntry[]
  probe:
    | { status: 'idle' }
    | { status: 'running' }
    | { status: 'failed'; failure: EmbedderProbeFailure }
  refusal: Step4Refusal | null
  onRetryListing: () => void
  onAdvancedSetup: () => void
  disabled?: boolean
}

const BYTES_PER_MB = 1_000_000

function optionValue(choice: EmbedderChoice): string {
  return `${choice.group}:${choice.modelId}`
}

// Split at the first colon: a provider id such as Ollama's `nomic-embed-text:latest` holds one.
function choiceOf(value: string): EmbedderChoice | null {
  const separator = value.indexOf(':')
  if (separator === -1) return null
  const group = value.slice(0, separator)
  const modelId = value.slice(separator + 1)
  return group === 'curated' || group === 'provider' ? { group, modelId } : null
}

function probeFailureOf(failure: EmbedderProbeFailure): ProbeFailure {
  return failure.kind === 'timeout'
    ? { kind: 'call', message: t('onboarding:embedder.probeTimeout') }
    : { kind: failure.kind, message: failure.message }
}

function damagedBody(refusal: Extract<Step4Refusal, { kind: 'damaged' }>): string {
  const modelLabel = getCatalogEntry(refusal.modelId)?.displayName ?? refusal.modelId
  const [first, ...rest] = refusal.missingFiles
  if (refusal.corruptMeta || first === undefined) {
    return embedGateBody({
      reason: 'model-files-missing',
      backend: 'local',
      modelLabel,
      corruptMeta: true,
      missingFiles: [],
    })
  }
  return embedGateBody({
    reason: 'model-files-missing',
    backend: 'local',
    modelLabel,
    corruptMeta: false,
    missingFiles: [first, ...rest],
  })
}

export function EmbedderStep({
  value,
  onChange,
  providerModels,
  probe,
  refusal,
  onRetryListing,
  onAdvancedSetup,
  disabled = false,
}: EmbedderStepProps): ReactElement {
  const refusalRegionRef = useRef<View>(null)
  const curatedGroup = t('onboarding:embedder.curatedGroup')
  const providerGroup = t('onboarding:embedder.providerGroup')
  const providerType = t('settings:providers.types.openai-compatible')
  const options: SelectOption[] = [
    ...EMBEDDER_CATALOG.models.map((entry) => ({
      value: optionValue({ group: 'curated', modelId: entry.id }),
      label: t('onboarding:embedder.curatedOption', {
        name: entry.displayName,
        size: Math.round(entry.size_bytes / BYTES_PER_MB),
      }),
      group: curatedGroup,
    })),
    ...providerModels.map((model) => ({
      value: optionValue({ group: 'provider', modelId: model.id }),
      label: t('onboarding:embedder.providerOption', { provider: providerType, model: model.id }),
      group: providerGroup,
    })),
  ]
  const description =
    value.group === 'curated' ? getCatalogEntry(value.modelId)?.shortDescription : undefined
  const advanced = disabled ? undefined : onAdvancedSetup

  // Retry unmounts when the refusal clears, and a focused element that unmounts drops focus on
  // <body>: hand it to the region, which stays mounted.
  const retry = () => {
    if (Platform.OS === 'web') (refusalRegionRef.current as unknown as HTMLElement | null)?.focus()
    onRetryListing()
  }

  return (
    <View className="gap-5">
      <View className="gap-1.5">
        <Heading level={2}>{t('onboarding:embedder.title')}</Heading>
        <Text size="sm" variant="muted">
          {t('onboarding:embedder.body')}
        </Text>
      </View>

      <FormRow label={t('onboarding:embedder.selectLabel')} stacked>
        <View className="gap-1.5">
          <Select
            mode="dropdown"
            label={t('onboarding:embedder.selectLabel')}
            options={options}
            value={optionValue(value)}
            disabled={disabled}
            onValueChange={(picked) => {
              const choice = choiceOf(picked)
              if (choice !== null) onChange(choice)
            }}
          />
          {description === undefined ? null : (
            <Text size="xs" variant="muted">
              {description}
            </Text>
          )}
        </View>
      </FormRow>

      {/* Always mounted, with the copy swapped in: a region that mounts with its text announces
          nothing on Android. Empty, it cancels the column's gap. */}
      <View
        role="status"
        aria-live="polite"
        // Android may flatten a layout-only view away, and its live region with it.
        collapsable={false}
        className={cn(probe.status === 'idle' && '-mt-5')}
      >
        {probe.status === 'running' ? (
          <Text size="sm" variant="muted">
            {t('onboarding:embedder.probing')}
          </Text>
        ) : null}
      </View>

      {/* Errors that hold the step up: a probe failure, or a refusal (the two never show together).
          Same contract as the probe's region; focusable so Retry can hand focus over. */}
      <View
        ref={refusalRegionRef}
        role="alert"
        aria-live="assertive"
        // Android may flatten a layout-only view away, and its live region with it.
        collapsable={false}
        tabIndex={Platform.OS === 'web' ? -1 : undefined}
        className={cn(refusal === null && probe.status !== 'failed' && '-mt-5')}
      >
        {probe.status === 'failed' ? (
          <ProbeFailureText failure={probeFailureOf(probe.failure)} />
        ) : null}
        {refusal?.kind === 'damaged' ? (
          <View className="gap-1 rounded-md border border-danger bg-bg-raised p-3">
            <Text size="sm" className="text-danger">
              {damagedBody(refusal)}
            </Text>
            <Text size="xs" variant="muted">
              {t('onboarding:embedder.damagedHint')}
            </Text>
          </View>
        ) : null}
        {refusal?.kind === 'listing-failed' ? (
          <View className="gap-2 rounded-md border border-danger bg-bg-raised p-3">
            <Text size="sm" className="text-danger">
              {t('onboarding:embedder.listingFailed')}
            </Text>
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={disabled}
              onPress={retry}
            >
              <Text>{t('onboarding:embedder.retry')}</Text>
            </Button>
          </View>
        ) : null}
      </View>

      <Text
        size="sm"
        accessibilityRole="link"
        aria-disabled={disabled}
        className={cn('text-accent underline', disabled && 'opacity-50')}
        onPress={advanced}
        {...webEnterProps(advanced)}
      >
        {t('onboarding:embedder.advancedSetup')}
      </Text>
    </View>
  )
}
