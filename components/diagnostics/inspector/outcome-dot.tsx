import type { ReactElement } from 'react'
import { View } from 'react-native'

import type { TurnCapture } from '@/lib/diagnostics'
import type { RunOutcome } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { FadeOnChange } from '../fade-on-change'
import { PulseDot } from '../pulse-dot'
import { outcomeLabel } from './run-labels'

const OUTCOME_CLASS: Readonly<Record<RunOutcome, string>> = {
  completed: 'bg-success-mark',
  aborted: 'bg-warning-mark',
  failed: 'bg-danger-mark',
}

/** A run's outcome in one dot, pulsing while the run is in flight. */
export function OutcomeDot({ run }: { run: TurnCapture }): ReactElement {
  const label = outcomeLabel(run)
  return (
    <View className="size-[8px] shrink-0">
      <FadeOnChange value={run.outcome ?? 'in-flight'}>
        {run.outcome === undefined ? (
          <PulseDot size="sm" accessibilityLabel={label} />
        ) : (
          // The press around it reads the label (lessons-learned/android-flattens-labelled-views.md).
          <View
            collapsable={false}
            role="img"
            accessibilityLabel={label}
            className={cn('size-[8px] rounded-full', OUTCOME_CLASS[run.outcome])}
          />
        )}
      </FadeOnChange>
    </View>
  )
}
