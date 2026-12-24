import { useContext, type ReactElement } from 'react'

import { Chip, type ChipTone } from '@/components/ui/chip'
import { Text, TextClassContext, type TextProps } from '@/components/ui/text'

/**
 * Row text in its resting tone. An open row's header sets a text class of its own, which wins:
 * muted and secondary fall below color.md's floors on the header's tint.
 */
export function RowText({
  variant,
  ...props
}: Omit<TextProps, 'variant'> & { variant: 'muted' | 'secondary' }): ReactElement {
  const headerClass = useContext(TextClassContext)
  return <Text size="xs" variant={headerClass === undefined ? variant : undefined} {...props} />
}

/** A static chip whose label, when the chip is outlined, follows the header as `RowText` does. */
export function RowChip({ tone, children }: { tone: ChipTone; children: string }): ReactElement {
  const headerClass = useContext(TextClassContext)
  if (tone !== 'neutral') return <Chip tone={tone}>{children}</Chip>
  return (
    <Chip>
      <Text size="xs" className={headerClass}>
        {children}
      </Text>
    </Chip>
  )
}
