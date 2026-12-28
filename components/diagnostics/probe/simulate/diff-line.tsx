import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'

import type { DiffCounts } from './row-change'
import { typeLabel } from '../sections/type-label'

export type DiffLineProps = {
  /** False until an edit has been applied. */
  edited: boolean
  counts: DiffCounts
  approximate: readonly RetrievalType[]
  refused: readonly RetrievalType[]
  /** The three counts alone, on one line. */
  compact?: boolean
}

/** Spoken apart from what is drawn: a screen reader would make "−2 dropped" a negative number. */
type Said = { drawn: string; spoken: string }

const SEPARATOR = ' · '

function saidCounts({ seated, dropped, changed }: DiffCounts): Said {
  return {
    drawn: [
      t('diagnostics:probe.simulate.diff.seated', { count: seated }),
      t('diagnostics:probe.simulate.diff.dropped', { count: dropped }),
      t('diagnostics:probe.simulate.diff.changed', { count: changed }),
    ].join(SEPARATOR),
    spoken: [
      t('diagnostics:probe.simulate.diff.label.seated', { count: seated }),
      t('diagnostics:probe.simulate.diff.label.dropped', { count: dropped }),
      t('diagnostics:probe.simulate.diff.label.changed', { count: changed }),
    ].join(', '),
  }
}

/** Empty where no type is of that kind. */
function saidTypes(kind: 'approximate' | 'refused', types: readonly RetrievalType[]): string[] {
  if (types.length === 0) return []
  const names = types.map((type) => typeLabel(type)).join(', ')
  return [t(`diagnostics:probe.simulate.diff.${kind}`, { types: names })]
}

function saidWhole({ edited, counts, approximate, refused }: DiffLineProps): Said {
  if (!edited) {
    const none = t('diagnostics:probe.simulate.diff.none')
    return { drawn: none, spoken: none }
  }
  const { drawn, spoken } = saidCounts(counts)
  const inexact = [...saidTypes('approximate', approximate), ...saidTypes('refused', refused)]
  return { drawn: [drawn, ...inexact].join(SEPARATOR), spoken: [spoken, ...inexact].join('. ') }
}

/** What an edit changed over the whole capture, and which types it can't answer exactly. */
export function DiffLine(props: DiffLineProps): ReactElement {
  const { counts, compact = false } = props
  const { drawn, spoken } = compact ? saidCounts(counts) : saidWhole(props)
  return (
    // Kept by Fabric, or Android has no node to announce from
    // (lessons-learned/android-flattens-live-regions.md).
    <View
      accessible
      collapsable={false}
      role="status"
      // The compact one shows over the whole line, which announces for both.
      aria-live={compact ? 'off' : 'polite'}
      aria-label={spoken}
      testID="probe-diff-line"
      className={compact ? 'min-w-0 shrink' : 'px-3 pt-2'}
    >
      <Text size={compact ? 'xs' : 'sm'} numberOfLines={compact ? 1 : undefined}>
        {`${drawn}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}
