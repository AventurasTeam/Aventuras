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
  /** The draft holds a value the simulator can't take: what stands here isn't its answer. */
  badValue: boolean
  counts: DiffCounts
  approximate: readonly RetrievalType[]
  refused: readonly RetrievalType[]
  /** The three counts alone, on one line. */
  compact?: boolean
}

/** Spoken apart from what is drawn: a screen reader would make "−2 dropped" a negative number. */
type Said = { items: string[]; spoken: string }

const SEPARATOR = ' · '
// Tied to the word before it, or it could start a row alone.
const TIED_SEPARATOR = '\u00A0· '

function saidCounts({ seated, dropped, changed }: DiffCounts): Said {
  return {
    items: [
      t('diagnostics:probe.simulate.diff.seated', { count: seated }),
      t('diagnostics:probe.simulate.diff.dropped', { count: dropped }),
      t('diagnostics:probe.simulate.diff.changed', { count: changed }),
    ],
    spoken: [
      t('diagnostics:probe.simulate.diff.label.seated', { count: seated }),
      t('diagnostics:probe.simulate.diff.label.dropped', { count: dropped }),
      t('diagnostics:probe.simulate.diff.label.changed', { count: changed }),
    ].join(t('diagnostics:probe.simulate.row.label.separator')),
  }
}

function saidTypes(kind: 'approximate' | 'refused', types: readonly RetrievalType[]): string[] {
  if (types.length === 0) return []
  const names = types.map(typeLabel).join(t('diagnostics:probe.simulate.exact.separator'))
  return [t(`diagnostics:probe.simulate.diff.${kind}`, { types: names })]
}

function saidWhole({ edited, badValue, counts, approximate, refused }: DiffLineProps): Said {
  if (!edited) {
    const none = badValue
      ? t('diagnostics:probe.simulate.diff.noneBadValue')
      : t('diagnostics:probe.simulate.diff.none')
    return { items: [none], spoken: none }
  }
  const { items, spoken } = saidCounts(counts)
  const more = [
    ...saidTypes('approximate', approximate),
    ...saidTypes('refused', refused),
    ...(badValue ? [t('diagnostics:probe.simulate.diff.badValue')] : []),
  ]
  return { items: [...items, ...more], spoken: [spoken, ...more].join('. ') }
}

/**
 * What an edit changed over the whole capture, which types it can't answer exactly, and whether a
 * bad value holds the answer to a newer one.
 */
export function DiffLine(props: DiffLineProps): ReactElement {
  const { counts, compact = false } = props
  const { items, spoken } = compact ? saidCounts(counts) : saidWhole(props)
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
      className={compact ? undefined : 'flex-row flex-wrap px-3 pt-2'}
    >
      {compact ? (
        <Text size="xs" numberOfLines={1}>
          {`${items.join(SEPARATOR)}${LABEL_SLACK}`}
        </Text>
      ) : (
        // A text each, so the line breaks between two items and inside only one longer than itself.
        items.map((item, index) => (
          <Text key={index} size="sm" className="max-w-full shrink">
            {`${item}${index < items.length - 1 ? TIED_SEPARATOR : ''}${LABEL_SLACK}`}
          </Text>
        ))
      )}
    </View>
  )
}
