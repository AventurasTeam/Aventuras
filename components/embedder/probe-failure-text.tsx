import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

/** `save` is a settings write that threw; the rest are a probe's result kinds. */
export type ProbeFailure = {
  kind: 'init' | 'call' | 'endpoint-changed' | 'provider-removed' | 'save'
  message: string
}

/** A probe's failed result as the failure its text shows. */
export function toProbeFailure(result: {
  kind: Exclude<ProbeFailure['kind'], 'save'>
  message: string
}): ProbeFailure {
  return { kind: result.kind, message: result.message }
}

export function ProbeFailureText({ failure }: { failure: ProbeFailure }): ReactElement {
  return (
    <View className="gap-1">
      <Text size="sm" className="text-danger">
        {t(`settings:embedderDefault.testFailed.${failure.kind}` as const)}
      </Text>
      <Text size="xs" variant="muted">
        {t('embedder:failure.technicalDetail')}
      </Text>
      <Text size="xs" className="font-mono">
        {failure.message}
      </Text>
    </View>
  )
}
