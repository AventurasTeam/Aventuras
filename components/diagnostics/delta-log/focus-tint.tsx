import type { ReactElement } from 'react'
import { View } from 'react-native'

import { POINTER_EVENTS_NONE } from '@/constants/styles'

import type { FocusTintProps } from './focus-tint-shared'

export { FOCUS_TINT_MS } from './focus-tint-shared'

/** A row with an arrival's tint fading once behind it, from `active` turning true. */
export function FocusTint({ active, children }: FocusTintProps): ReactElement {
  return (
    <View>
      {active ? (
        <View
          testID="diagnostics-focus-tint"
          style={POINTER_EVENTS_NONE}
          // Clear at rest, so the row doesn't flash back once the fade ends.
          className="absolute inset-0 animate-hub-tint bg-selection-bg opacity-0"
        />
      ) : null}
      {children}
    </View>
  )
}
