import { ChevronDown } from 'lucide-react-native'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { Icon } from '@/components/ui/icon'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { db } from '@/lib/db'
import { diagnosticsHubStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { ActionIdChip } from './action-id-chip'

// Inset rings: the list a row sits in clips an outside one.
const TRIGGER_CLASS = cn(
  'min-w-0 flex-1 flex-row items-center gap-3 rounded-sm px-row-x-sm py-row-y-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
export const PHONE_PRESS_CLASS = cn(
  'min-w-0 flex-1 gap-1 py-row-y-sm pl-row-x-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
// Fixed, and wider than any chip at any density: otherwise the row's flexible cell takes up each
// chip's difference, and the cells before the chip fall out of line from row to row.
const CHIP_COLUMN_CLASS = 'w-20 shrink-0 items-end'
const EXPANSION_CLASS = 'pb-row-y-md pl-12 pr-row-x-sm'

/** The row's run id; a press arrives in the inspector for that run. */
export function RowActionChip({ actionId }: { actionId?: string }): ReactElement {
  return (
    <ActionIdChip
      actionId={actionId}
      onPress={
        actionId === undefined
          ? undefined
          : () => void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, db)
      }
    />
  )
}

/** Controls that sit beside the trigger, never inside it. */
export function RowControls({
  actionId,
  showActionChip,
  trailingAction,
}: {
  actionId?: string
  showActionChip: boolean
  trailingAction?: ReactNode
}): ReactElement | null {
  if (!showActionChip && trailingAction === undefined) return null
  return (
    <View className="shrink-0 flex-row items-center gap-1">
      {showActionChip ? (
        <View className={CHIP_COLUMN_CLASS}>
          <RowActionChip actionId={actionId} />
        </View>
      ) : null}
      {trailingAction}
    </View>
  )
}

function RowChevron({ expanded }: { expanded: boolean }): ReactElement {
  return (
    <View
      className={cn(
        'w-6 shrink-0 items-center',
        expanded ? 'rotate-0' : '-rotate-90',
        Platform.select({ web: 'transition-transform duration-fast' }),
      )}
    >
      <Icon as={ChevronDown} size="sm" className="text-fg-muted" />
    </View>
  )
}

export type DisclosureProps = {
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  /** The trigger's cells, after the chevron. */
  cells: ReactNode
  beside: ReactNode
  content: ReactNode
}

export function RowDisclosure({
  expanded,
  onExpandedChange,
  cells,
  beside,
  content,
}: DisclosureProps): ReactElement {
  return (
    <>
      <View className="flex-row items-center pr-row-x-sm">
        <Pressable
          role="button"
          accessibilityRole="button"
          aria-expanded={expanded}
          accessibilityState={{ expanded }}
          onPress={() => onExpandedChange(!expanded)}
          className={TRIGGER_CLASS}
        >
          <RowChevron expanded={expanded} />
          {cells}
        </Pressable>
        {beside}
      </View>
      {expanded ? <View className={EXPANSION_CLASS}>{content}</View> : null}
    </>
  )
}

/**
 * The phone row's Sheet. `mounted` holds from the first open on, so a close still animates out; a
 * row never opened has none.
 */
export function useRowSheet(
  expanded: boolean,
  onExpandedChange: (expanded: boolean) => void,
): { mounted: boolean; open: boolean } {
  const focused = useIsRouteFocused()
  const [mounted, setMounted] = useState(expanded)
  if (expanded && !mounted) setMounted(true)
  // lessons-learned/portaled-overlay-outlives-screen-focus.md: a covered hub's Sheet closes.
  useEffect(() => {
    if (expanded && !focused) onExpandedChange(false)
  }, [expanded, focused, onExpandedChange])
  return { mounted, open: expanded && focused }
}
