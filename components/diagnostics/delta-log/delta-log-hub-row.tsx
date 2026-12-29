import type { ReactElement } from 'react'
import { View } from 'react-native'

import { DeltaLogRow } from '@/components/compounds/delta-log-row'
import { JSONViewer } from '@/components/compounds/json-viewer'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { useTier } from '@/hooks/use-tier'
import { db, type Delta } from '@/lib/db'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { ActionIdChip } from '../action-id-chip'
import { EntryRef } from '../entry-ref'
import { useRowSheet, type RowActionProps } from '../row-disclosure'
import { useHubDiagnostics } from '../use-hub-diagnostics'
import type { DeltaRowView } from './use-delta-row-views'

export type DeltaLogHubRowProps = {
  view: DeltaRowView
  /** Its Raw JSON viewer is open. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  showActionChip: boolean
} & RowActionProps

const DELTA_ROW_TEST_ID = 'diagnostics-delta-row'

function TurnChip({ delta }: { delta: Delta }): ReactElement {
  const { actionId, branchId, id } = delta
  const captured = useHubDiagnostics((state) =>
    state.turnCaptures.some((run) => run.actionId === actionId),
  )
  // Outside a run it has no capture to age out: the inspector finds its turn by its position.
  const userEdit = delta.source === 'user_edit'
  const agedOut = !captured && !userEdit ? t('diagnostics:deltas.agedOut') : undefined
  const press = () => {
    if (agedOut !== undefined) toast.info(agedOut)
    else if (captured) void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, db)
    else {
      void diagnosticsHubStore.arrive(
        { tab: 'turns', focusBranchId: branchId, focusDeltaId: id },
        db,
      )
    }
  }
  return (
    <ReasonTooltip reason={agedOut}>
      <ActionIdChip actionId={actionId} onPress={press} hint={agedOut} />
    </ReasonTooltip>
  )
}

/** A press opens the stored record's Raw JSON at every tier; footer controls act on their own. */
export function DeltaLogHubRow({
  view,
  expanded,
  onExpandedChange,
  showActionChip,
  trailingAction,
  sheetAction,
}: DeltaLogHubRowProps): ReactElement {
  const phone = useTier() === 'phone'
  const sheet = useRowSheet(expanded, onExpandedChange)
  const { delta, entry } = view
  const hasFooter = showActionChip || entry !== null || trailingAction !== undefined
  return (
    <View testID={DELTA_ROW_TEST_ID} className="border-b border-border">
      <DeltaLogRow
        delta={view.row}
        cutFieldPathFirst
        onPress={() => onExpandedChange(true)}
        footer={
          hasFooter ? (
            <View
              className={cn(
                'flex-row flex-wrap items-center gap-x-2 gap-y-1',
                // `content-center`, since a wrapping line otherwise sits at the floor's top.
                phone ? 'min-h-touch content-center' : 'pt-1',
              )}
            >
              {showActionChip ? (
                // Android clips the chip's hit slop to its parent: the line's floor is no help
                // once it wraps, so the chip has a box of its own.
                <View className={cn(phone && 'min-h-touch justify-center')}>
                  <TurnChip delta={delta} />
                </View>
              ) : null}
              {entry !== null ? <EntryRef {...entry} /> : null}
              {trailingAction !== undefined ? (
                // Android clips the action's hit slop to this box, so on phone it takes the floor too.
                <View className={cn('ml-auto', phone && 'min-h-touch justify-center')}>
                  {trailingAction}
                </View>
              ) : null}
            </View>
          ) : undefined
        }
      />
      {sheet.mounted ? (
        <JSONViewer
          open={sheet.open}
          onOpenChange={onExpandedChange}
          title={view.sheetTitle}
          data={delta}
          editHint={false}
          headerAction={sheetAction}
        />
      ) : null}
    </View>
  )
}
