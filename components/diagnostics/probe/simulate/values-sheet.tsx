import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { Sheet, SheetContent } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

import { DiffCountsLine, type DiffLineProps } from './diff-line'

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
  /** Its counts are drawn in the heading once an edit is applied. Null: no result to compare. */
  diff: DiffLineProps | null
  /** The values panel. */
  children: ReactNode
}): ReactElement {
  const title = t('diagnostics:probe.simulate.sheet.title')
  return (
    // By label, though a heading shows: a native bottom Sheet takes its name from nothing else.
    <Sheet open={open} onOpenChange={onOpenChange} ariaLabel={title}>
      {/* The panel insets itself by 12, as it does in its column. */}
      <SheetContent size="medium" className="px-3">
        <View className="mx-3 border-b border-border pb-3">
          <Heading level={2} size="base">
            {`${title}${LABEL_SLACK}`}
          </Heading>
          {/* Under the title: beside it they'd wrap as they grow. Their line is kept while there are
              none, or the input being typed in would move as they come. */}
          {diff?.edited ? (
            <DiffCountsLine counts={diff.counts} />
          ) : (
            <Text aria-hidden size="xs">
              {'\u00A0'}
            </Text>
          )}
        </View>
        {children}
      </SheetContent>
    </Sheet>
  )
}
