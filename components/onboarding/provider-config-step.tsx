import { Check, TriangleAlert } from 'lucide-react-native'
import { useRef, useState, type ReactElement } from 'react'
import { Linking, Platform, View } from 'react-native'

import { providerFaultReason } from '@/components/app-settings/provider-card-reasons'
import { FormRow } from '@/components/compounds/form-row'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_NONE } from '@/constants/styles'
import type { OnboardingProviderType } from '@/lib/actions'
import type { TestProviderResult } from '@/lib/ai'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { cn } from '@/lib/utils'

import { ONBOARDING_KEY_URLS } from './key-urls'
import type { ProviderCheckFailure, ProviderFields } from './onboarding-machine'
import type { ProviderFieldFaults } from './provider-step'
import { StepLink } from './step-link'

export type ProviderConfigStepProps = {
  type: OnboardingProviderType
  fields: ProviderFields
  faults: ProviderFieldFaults
  onFieldsChange: (patch: Partial<ProviderFields>) => void
  test: { status: 'idle' } | { status: 'running' } | { status: 'done'; result: TestProviderResult }
  onTest: () => void
  check:
    | { status: 'idle' }
    | { status: 'running' }
    | { status: 'failed'; failure: ProviderCheckFailure }
  onRetry: () => void
  disabled?: boolean
}

type Tone = 'muted' | 'success' | 'danger'

const TONE_CLASS: Record<Tone, string> = {
  muted: 'text-fg-muted',
  success: 'text-success',
  danger: 'text-danger',
}

// The key table is ours, but a bad edit must not hand Android's ACTION_VIEW another scheme.
function openKeyPage(url: string): void {
  if (!/^https?:\/\//i.test(url)) {
    logger.warn('app.onboarding_key_link_blocked', { url })
    return
  }
  void Linking.openURL(url).catch((error: unknown) => {
    logger.error('app.onboarding_key_link_open_failed', { url, error: messageOf(error) })
  })
}

function testLine(
  test: ProviderConfigStepProps['test'],
  compatible: boolean,
  provider: string,
): { text: string; tone: Tone } | null {
  switch (test.status) {
    case 'idle':
      return null
    case 'running':
      return { text: t('onboarding:providerConfig.testRunning'), tone: 'muted' }
    case 'done':
      if (test.result.ok) return { text: t('onboarding:providerConfig.testOk'), tone: 'success' }
      return {
        text: compatible
          ? t('onboarding:providerConfig.testFailedCompatible')
          : t('onboarding:providerConfig.testFailed', { provider }),
        tone: 'danger',
      }
  }
}

// An untouched empty endpoint is a field not yet filled, not a mistake to flag.
function endpointError(
  fault: ProviderFieldFaults['endpoint'],
  touched: boolean,
): string | undefined {
  if (fault === 'endpointNotUrl') {
    return providerFaultReason({ field: 'endpoint', kind: 'not-http-url' })
  }
  if (fault === 'endpointRequired' && touched) {
    return providerFaultReason({ field: 'endpoint', kind: 'required' })
  }
  return undefined
}

export function ProviderConfigStep({
  type,
  fields,
  faults,
  onFieldsChange,
  test,
  onTest,
  check,
  onRetry,
  disabled = false,
}: ProviderConfigStepProps): ReactElement {
  const [endpointTouched, setEndpointTouched] = useState(false)
  const errorRegionRef = useRef<View>(null)
  const compatible = type === 'openai-compatible'
  const provider = t(`settings:providers.types.${type}`)
  const keyUrl = type === 'openai-compatible' ? null : ONBOARDING_KEY_URLS[type]
  const faulted = faults.apiKey !== undefined || faults.endpoint !== undefined
  const keyError =
    faults.apiKey === undefined
      ? undefined
      : providerFaultReason({ field: 'apiKey', kind: 'unsendable' })
  const endpointMessage = endpointError(faults.endpoint, endpointTouched)
  const testLabel = t('onboarding:providerConfig.test')
  const line = testLine(test, compatible, provider)
  const checkFailed = check.status === 'failed'

  // The error box unmounts when the retry flips the check to running, and a focused element that
  // unmounts drops focus on <body>: hand it to the region, which stays mounted.
  const retry = () => {
    if (Platform.OS === 'web') (errorRegionRef.current as unknown as HTMLElement | null)?.focus()
    onRetry()
  }

  return (
    <View className="gap-5">
      <View className="gap-2">
        <Heading level={2} size="base">
          {compatible
            ? t('onboarding:providerConfig.titleCompatible')
            : t('onboarding:providerConfig.titleNative', { provider })}
        </Heading>
        <View className="h-px bg-border" />
      </View>

      {compatible ? (
        <FormRow
          label={t('onboarding:providerConfig.endpoint')}
          required
          stacked
          error={endpointMessage}
        >
          <Input
            accessibilityLabel={t('onboarding:providerConfig.endpoint')}
            value={fields.endpoint}
            onChangeText={(endpoint) => {
              setEndpointTouched(true)
              onFieldsChange({ endpoint })
            }}
            placeholder={t('onboarding:providerConfig.endpointPlaceholder')}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            editable={!disabled}
            aria-invalid={endpointMessage !== undefined}
          />
        </FormRow>
      ) : null}

      <FormRow
        label={t('onboarding:providerConfig.apiKey')}
        hint={compatible ? t('onboarding:providerConfig.apiKeyOptional') : undefined}
        stacked
        error={keyError}
      >
        <View className="gap-1.5">
          <View className="flex-row items-center gap-2">
            <View className="min-w-0 flex-1">
              <Input
                secureTextEntry
                accessibilityLabel={t('onboarding:providerConfig.apiKey')}
                value={fields.apiKey}
                onChangeText={(apiKey) => onFieldsChange({ apiKey })}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                editable={!disabled}
                aria-invalid={keyError !== undefined}
                className="web:font-mono"
              />
            </View>
            <Button
              variant="secondary"
              disabled={disabled || faulted}
              aria-busy={test.status === 'running'}
              // Unlabelled, Android keeps reading "busy" once the test ends.
              accessibilityLabel={testLabel}
              onPress={onTest}
            >
              <Text>{testLabel}</Text>
            </Button>
          </View>
          {/* Focus stays on Test, which a running test doesn't disable. Mounted before any run, so
              the region announces the line it gains. Empty, it cancels the column's gap. */}
          <View
            role="status"
            aria-live="polite"
            // Android may flatten a layout-only view away, and its live region with it.
            collapsable={false}
            className={cn('flex-row items-center gap-1.5', line === null && '-mt-1.5')}
          >
            {line === null ? null : (
              <>
                {line.tone === 'success' ? (
                  <Icon as={Check} size="sm" className="text-success" />
                ) : null}
                <Text size="sm" className={cn('flex-1', TONE_CLASS[line.tone])}>
                  {line.text}
                </Text>
              </>
            )}
          </View>
        </View>
      </FormRow>

      {keyUrl === null ? null : (
        <StepLink
          label={t('onboarding:providerConfig.keyLink', { provider })}
          onPress={() => openKeyPage(keyUrl)}
        />
      )}

      {compatible ? (
        <View className="relative flex-row items-start gap-2 overflow-hidden rounded-md border border-warning px-3 py-2.5">
          <View
            aria-hidden
            style={POINTER_EVENTS_NONE}
            className="absolute inset-0 bg-warning opacity-[.12]"
          />
          <Icon as={TriangleAlert} size="sm" className="mt-0.5 text-warning" />
          <Text size="sm" className="flex-1">
            {t('onboarding:providerConfig.compatibleWarning')}
          </Text>
        </View>
      ) : null}

      {/* Always mounted, with the copy swapped in: a region that mounts with its text announces
          nothing on Android. Focusable so Retry can hand focus over before it unmounts. */}
      <View
        ref={errorRegionRef}
        role="alert"
        aria-live="assertive"
        // Android may flatten a layout-only view away, and its live region with it.
        collapsable={false}
        tabIndex={Platform.OS === 'web' ? -1 : undefined}
        className={cn(!checkFailed && '-mt-5')}
      >
        {check.status === 'failed' ? (
          <View className="gap-2 rounded-md border border-danger bg-bg-raised p-3">
            <Text size="sm" className="text-danger">
              {check.failure.kind === 'auth'
                ? t('onboarding:providerConfig.rejected', { provider })
                : t('onboarding:providerConfig.unreachable', { provider })}
            </Text>
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={disabled}
              onPress={retry}
            >
              <Text>{t('onboarding:providerConfig.retry')}</Text>
            </Button>
          </View>
        ) : null}
      </View>
    </View>
  )
}
