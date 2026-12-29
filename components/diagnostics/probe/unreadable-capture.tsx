import type { ReactElement } from 'react'
import { ScrollView } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { EmptyState } from '@/components/ui/empty-state'

/** Why a capture can't be shown, in its sections' place. Scrolls where it doesn't fit. */
export function UnreadableCapture({ sentence }: { sentence: string }): ReactElement {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
      <EmptyState title={`${sentence}${LABEL_SLACK}`} />
    </ScrollView>
  )
}
