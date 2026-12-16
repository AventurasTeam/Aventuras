import type { ReactElement } from 'react'
import { View } from 'react-native'

import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

export type ProbeFailure = { kind: 'init' | 'call' | 'endpoint-changed'; message: string }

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
