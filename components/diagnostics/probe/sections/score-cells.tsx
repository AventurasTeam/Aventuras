import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import type { RetrievalType } from '@/lib/retrieval'

import { columnSpecs, type CellTone, type ColumnContext } from './score-columns'
import type { ScoreRow } from './score-rows'
import type { ScoreColumn, ScoreTableProps } from './score-table-shared'

export const TONE_CLASS: Readonly<Record<CellTone, string>> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
}

/** A cell without a tone is its bare string, so a muted row's colour reaches it from the table. */
export function scoreColumns(type: RetrievalType, ctx: ColumnContext): ScoreColumn<ScoreRow>[] {
  return columnSpecs(type, ctx).map(({ id, header, width, align, text, tone }) => ({
    id,
    header,
    width,
    align,
    cell: (row: ScoreRow) => {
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
