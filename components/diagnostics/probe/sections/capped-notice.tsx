import type { ReactElement, ReactNode } from 'react'
import { ScrollView } from 'react-native'

// The scroller grows by default: at 0 a short notice takes its own height, under the ceiling.
const CAPPED = { flexGrow: 0, maxHeight: '33%' } as const

/** A notice over a table: at most a third of its parent's height, scrolling inside itself. */
export function CappedNotice({
  children,
  testID,
}: {
  children: ReactNode
  testID?: string
}): ReactElement {
  return (
    <ScrollView testID={testID} style={CAPPED} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  )
}
