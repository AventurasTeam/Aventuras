import type { ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { DeltaLogRow } from '@/components/compounds/delta-log-row'
import { JSONViewer } from '@/components/compounds/json-viewer'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { db, type Delta } from '@/lib/db'
import { useDiagnosticsStore } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { diagnosticsHubStore } from '@/lib/stores'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { ActionIdChip } from '../action-id-chip'
import { useRowSheet, type RowActionProps } from '../row-disclosure'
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
  const captured = useDiagnosticsStore((state) =>
    state.turnCaptures.some((run) => run.actionId === actionId),
  )
  // A user edit belongs to no run, so it has no capture to age out: the inspector finds its turn.
  const userEdit = delta.source === 'user_edit'
  const agedOut = !userEdit && !captured
  const press = () => {
    if (agedOut) toast.info(t('diagnostics:deltas.agedOut'))
    else if (userEdit) {
      void diagnosticsHubStore.arrive(
        { tab: 'turns', focusBranchId: branchId, focusDeltaId: id },
        db,
      )
    } else void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, db)
  }
  return (
    <ReasonTooltip reason={agedOut ? t('diagnostics:deltas.agedOut') : undefined}>
      <ActionIdChip actionId={actionId} onPress={press} />
    </ReasonTooltip>
  )
}

function EntryRef({ label, open }: NonNullable<DeltaRowView['entry']>): ReactElement {
  const phone = useTier() === 'phone'
  if (open === null) {
    return (
      <Text size="sm" variant="muted">
        {label}
      </Text>
    )
  }
  return (
    <Pressable
      accessibilityRole="link"
      onPress={open}
      {...webEnterProps(open)}
      className={cn(
        'rounded-sm',
        // touch.md → Touch-target floor.
        phone && 'min-h-touch justify-center',
        Platform.select({
          web: 'cursor-pointer outline-none hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="sm" className="underline">
        {t('diagnostics:deltas.entryLink', { entry: label })}
      </Text>
    </Pressable>
  )
}

/**
 * One delta. Its press opens the Raw JSON viewer on the stored record at every tier; the turn chip,
 * the entry and the host's action are controls of their own in the footer.
 */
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
        onPress={() => onExpandedChange(true)}
        footer={
          hasFooter ? (
            <View
              className={cn(
                'flex-row flex-wrap items-center gap-x-2 gap-y-1',
                // Android clips the chip's hit slop to this line. `content-center`, since a
                // wrapping line otherwise sits at the floor's top.
                phone ? 'min-h-touch content-center' : 'pt-1',
              )}
            >
              {showActionChip ? <TurnChip delta={delta} /> : null}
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
