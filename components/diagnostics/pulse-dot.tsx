import type { ReactElement } from 'react'
import { View } from 'react-native'

import { cn } from '@/lib/utils'

import { usePulseDotClass, type PulseDotProps } from './pulse-dot-shared'

export function PulseDot({ size, accessibilityLabel }: PulseDotProps): ReactElement {
  const dotClass = usePulseDotClass(size)
  return (
    <View
      role="img"
      accessibilityLabel={accessibilityLabel}
      className={cn('shrink-0 animate-hub-pulse motion-reduce:animate-none', dotClass)}
    />
  )
}
