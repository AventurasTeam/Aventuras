import type { ReactElement } from 'react'
import { View } from 'react-native'

import { cn } from '@/lib/utils'

type PulseDotProps = { size: 'sm' | 'md'; accessibilityLabel: string }

const SIZE_CLASS: Record<PulseDotProps['size'], string> = { sm: 'size-2', md: 'size-[15px]' }

export function PulseDot({ size, accessibilityLabel }: PulseDotProps): ReactElement {
  return (
    <View
      role="img"
      accessibilityLabel={accessibilityLabel}
      className={cn(
        'shrink-0 animate-hub-pulse rounded-full bg-fg-muted motion-reduce:animate-none',
        SIZE_CLASS[size],
      )}
    />
  )
}
