import { useContext, type ReactElement } from 'react'

import { breakable } from '@/components/ui/breakable'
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

/** The first line of an opened body: what the row above it cuts or leaves out. */
export function BodyLine({ children }: { children: string }): ReactElement {
  return (
    <Text size="xs" variant="muted" className="pt-3 font-mono font-normal">
      {breakable(children)}
    </Text>
  )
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
