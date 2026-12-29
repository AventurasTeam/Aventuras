import type { ReactElement } from 'react'
import { View } from 'react-native'

import { t } from '@/lib/i18n'

import { DiffLine, spokenDiff, type DiffLineProps } from './diff-line'
import { typeOfBudget, type BudgetLeaf } from './simulate-edit'
import { ProbeNotice } from '../probe-notice'
import { typeLabel } from '../sections/type-label'
import { UnreadableCapture } from '../unreadable-capture'

export type SimulateSays =
  | { kind: 'diff'; diff: DiffLineProps }
  /** The captured budget the ranker refuses. */
  | { kind: 'bad-budget'; leaf: BudgetLeaf }
  | { kind: 'damaged' }

function wordsOf(says: SimulateSays): string {
  switch (says.kind) {
    case 'diff':
      return spokenDiff(says.diff)
    case 'bad-budget':
      return t('diagnostics:probe.simulate.badBudget', { type: typeLabel(typeOfBudget(says.leaf)) })
    case 'damaged':
      return t('diagnostics:probe.capture.unreadable.damaged')
  }
}

function Drawn({ says, words }: { says: SimulateSays; words: string }): ReactElement {
  switch (says.kind) {
    case 'diff':
      return <DiffLine {...says.diff} />
    case 'bad-budget':
      return (
        // The inset the line in its place has of its own.
        <View className="px-3 pt-2">
          <ProbeNotice tone="warning">{words}</ProbeNotice>
        </View>
      )
    case 'damaged':
      return <UnreadableCapture sentence={words} />
  }
}

/**
 * What a simulation says over the sections, and its one live region. Mounted from inspect on, where
 * it is empty: a region that mounts with its words says nothing
 * (lessons-learned/android-flattens-live-regions.md).
 */
export function SimulateStatus({ says }: { says: SimulateSays | null }): ReactElement {
  const words = says === null ? '' : wordsOf(says)
  return (
    <View
      accessible={says !== null}
      collapsable={false}
      role="status"
      aria-live="polite"
      // Never undefined: Android keeps a label its view no longer has.
      aria-label={words}
      className={says?.kind === 'damaged' ? 'min-h-0 flex-1' : undefined}
    >
      {says === null ? null : <Drawn says={says} words={words} />}
    </View>
  )
}
