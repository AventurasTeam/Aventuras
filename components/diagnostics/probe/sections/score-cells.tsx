import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'
import { cn } from '@/lib/utils'

import {
  columnSpecs,
  type CellMark,
  type CellTone,
  type ColumnContext,
  type ColumnSpec,
} from './score-columns'
import type { ScoreRow } from './score-rows'
import type { ScoreColumn, ScoreTableProps } from './score-table-shared'

export const TONE_CLASS: Readonly<Record<CellTone, string>> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
}

// An empty text has no height, and the mark under it would stand on the first line.
const NO_VALUE = '\u00A0'

/** A value over its mark. The mark is primary on a muted row too: a moved rank gives no tint. */
function MarkedCell({
  text,
  mark: { line, arrow },
  align,
}: {
  text: string
  mark: CellMark
  align: ColumnSpec['align']
}): ReactElement {
  return (
    // An RN View in the web table's cell keeps its content's width unless told.
    <View className={cn('min-w-0 shrink', align === 'end' && 'items-end')}>
      <View className="flex-row items-center gap-1">
        {arrow === undefined ? null : (
          <Text aria-hidden size="xs">
            {`${arrow}${LABEL_SLACK}`}
          </Text>
        )}
        <Text size="xs" numberOfLines={1} className="shrink">
          {`${text === '' ? NO_VALUE : text}${LABEL_SLACK}`}
        </Text>
      </View>
      <Text size="xs" numberOfLines={1} className="text-fg-primary">
        {`${line}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

/** A bare string where a cell has neither mark nor tone, so a muted row's colour reaches it. */
export function scoreColumns(type: RetrievalType, ctx: ColumnContext): ScoreColumn<ScoreRow>[] {
  return columnSpecs(type, ctx).map(({ id, header, width, align, text, tone, mark }) => ({
    id,
    header,
    width,
    align,
    cell: (row: ScoreRow) => {
      const rowMark = mark?.(row) ?? null
      if (rowMark !== null) return <MarkedCell text={text(row)} mark={rowMark} align={align} />
      const rowTone = tone?.(row) ?? null
      if (rowTone === null) return text(row)
      return (
        <Text size="xs" numberOfLines={1} className={TONE_CLASS[rowTone]}>
          {`${text(row)}${LABEL_SLACK}`}
        </Text>
      )
    },
  }))
}

function NameCell({ name, revived }: { name: string; revived: boolean }): ReactElement {
  // The table's name cell is a row: an RN View there keeps its content's width unless told, and the
  // mark goes to the cell's far edge.
  return (
    <View className="min-w-0 flex-1 flex-row items-center gap-2">
      <Text size="xs" numberOfLines={1} className="shrink">
        {`${name}${LABEL_SLACK}`}
      </Text>
      {revived ? (
        <View collapsable={false} className="ml-auto shrink-0">
          <Text size="xs" numberOfLines={1} className="font-medium">
            {`${t('diagnostics:probe.sections.revivedMark')}${LABEL_SLACK}`}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

/** The mark has no label of its own: the row's label says "revived" (`rowLabelOf`). */
export function nameColumn({ revived }: ColumnContext): ScoreTableProps<ScoreRow>['name'] {
  return {
    header: t('diagnostics:probe.sections.columns.name'),
    cell: (row) => <NameCell name={row.captured.display_name} revived={revived.has(row)} />,
  }
}
