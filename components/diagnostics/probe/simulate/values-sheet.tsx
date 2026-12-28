import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { t } from '@/lib/i18n'

import { DiffLine, type DiffLineProps } from './diff-line'

/**
 * The values panel on phone. Its heading repeats the diff line's counts: the keyboard lifts the
 * Sheet over the line itself, and the scrim dims it at all times.
 */
export function ValuesSheet({
  open,
  onOpenChange,
  diff,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Drawn compact in the heading. Null: no result to compare. */
  diff: Omit<DiffLineProps, 'compact'> | null
  /** The values panel. */
  children: ReactNode
}): ReactElement {
  const title = t('diagnostics:probe.simulate.sheet.title')
  return (
    // By label, though a heading shows: a native bottom Sheet takes its name from nothing else.
    <Sheet open={open} onOpenChange={onOpenChange} ariaLabel={title}>
      {/* The panel insets itself by 12, as it does in its column. */}
      <SheetContent size="medium" className="px-3">
        <View className="mx-3 flex-row flex-wrap items-baseline justify-between gap-x-3 border-b border-border pb-3">
          <Heading level={2} size="base">
            {`${title}${LABEL_SLACK}`}
          </Heading>
          {diff === null ? null : <DiffLine {...diff} compact />}
        </View>
        {children}
      </SheetContent>
    </Sheet>
  )
}
