import { useContext } from 'react'

import { TextClassContext } from '@/components/ui/text'
import { cn } from '@/lib/utils'

export type PulseDotProps = { size: 'sm' | 'md'; accessibilityLabel: string }

// In px: a rem is 14 on native.
const SIZE_CLASS: Record<PulseDotProps['size'], string> = { sm: 'size-[8px]', md: 'size-[15px]' }

/** Primary on an open row's header, as `RowText` is: muted falls under 3:1 on the header's tint. */
export function usePulseDotClass(size: PulseDotProps['size']): string {
  const headerClass = useContext(TextClassContext)
  return cn(
    'rounded-full',
    headerClass === undefined ? 'bg-fg-muted' : 'bg-fg-primary',
    SIZE_CLASS[size],
  )
}
