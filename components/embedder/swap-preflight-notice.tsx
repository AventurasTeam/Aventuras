import { View } from 'react-native'

import { Text } from '@/components/ui/text'
import type { SwapPreflightState } from '@/hooks/use-swap-preflight'
import { t } from '@/lib/i18n'

import { swapPreflightReasonText } from './swap-preflight-copy'

type SwapPreflightNoticeProps = {
  preflight: SwapPreflightState
  lastError: string | null
}

/** A resume surface's pre-flight line; an unresolvable target outranks an older last error. */
export function SwapPreflightNotice({ preflight, lastError }: SwapPreflightNoticeProps) {
  if (preflight.status === 'checking') {
    return (
      <View role="status">
        <Text size="sm" variant="muted">
          {t('storySettings:swap.preflight.checking')}
        </Text>
      </View>
    )
  }
  if (preflight.status === 'unresolvable') {
    return (
      <View role="alert" className="gap-1 rounded-md border border-warning p-3">
        <Text size="sm" className="font-medium">
          {t('storySettings:swap.preflight.unresolvableTitle')}
        </Text>
        <Text size="sm" variant="secondary">
          {swapPreflightReasonText(preflight)}
        </Text>
      </View>
    )
  }
  if (lastError == null) return null
  return (
    <View role="alert">
      <Text size="sm" className="text-danger">
        {t('storySettings:swap.preflight.lastError', { message: lastError })}
      </Text>
    </View>
  )
}

export type { SwapPreflightNoticeProps }
