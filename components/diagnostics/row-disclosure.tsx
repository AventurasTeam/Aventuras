import { ChevronDown } from 'lucide-react-native'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { Icon } from '@/components/ui/icon'
import { TextClassContext } from '@/components/ui/text'
import { POINTER_EVENTS_BOX_NONE, POINTER_EVENTS_NONE } from '@/constants/styles'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { db } from '@/lib/db'
import { diagnosticsHubStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { ActionIdChip, ActionIdChipRoom } from './action-id-chip'

// `HH:MM:SS` and no wider: a call's first line on a 320 px phone has no room to spare. A minimum,
// as Android's font size grows the text and not the column.
export const TIME_CLASS = 'min-w-[60px] shrink-0 font-mono font-normal'
// Inset rings: the list a row sits in clips an outside one.
const TRIGGER_CLASS = cn(
  'min-w-0 flex-1 flex-row items-center gap-3 rounded-sm px-row-x-sm py-row-y-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
const PHONE_PRESS_CLASS = cn(
  'gap-1 px-row-x-sm py-row-y-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
// Fixed, and wider than any chip at any density: the chip or the placeholder stretches to fill it,
// and the cells before it stay in line from row to row.
const CHIP_COLUMN_CLASS = 'w-20 shrink-0'
const EXPANSION_CLASS = 'border-t border-border pb-row-y-md pl-12 pr-row-x-sm'

/**
 * A host's own action on a row, in two forms: a row that offers it takes both. A wide call or log
 * row draws the first, a two-line one the second; a delta row shows both at every tier.
 */
export type RowActionProps =
  | {
      /**
       * Beside a call or log row's trigger; at the end of a delta row's footer. An element: bare
       * text crashes on native.
       */
      trailingAction: ReactElement
      /** In the header of the row's Sheet; a press closes the Sheet first. */
      sheetAction: { label: string; onPress: () => void }
    }
  | { trailingAction?: undefined; sheetAction?: undefined }

function RowActionChip({ actionId }: { actionId?: string }): ReactElement {
  if (actionId === undefined) return <ActionIdChip />
  return (
    <ActionIdChip
      actionId={actionId}
      onPress={() => void diagnosticsHubStore.arrive({ tab: 'turns', actionId }, db)}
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
  trailingAction?: ReactElement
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
        Platform.select({
          web: 'transition-transform duration-fast motion-reduce:transition-none',
        }),
      )}
    >
      <Icon as={ChevronDown} size="sm" className={cn(!expanded && 'text-fg-muted')} />
    </View>
  )
}

type DisclosureProps = {
  testID: string
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  /** The trigger's cells, after the chevron. */
  cells: ReactNode
  beside: ReactNode
  content: ReactNode
}

/** The wide row: its trigger, the controls beside it and the body it opens. */
export function RowDisclosure({
  testID,
  expanded,
  onExpandedChange,
  cells,
  beside,
  content,
}: DisclosureProps): ReactElement {
  return (
    <View testID={testID} className={cn('border-b border-border', expanded && 'bg-bg-raised')}>
      <TextClassContext.Provider value={expanded ? 'text-fg-primary' : undefined}>
        <View
          className={cn('flex-row items-center gap-1 pr-row-x-sm', expanded && 'bg-tint-hover')}
        >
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
      </TextClassContext.Provider>
      {expanded ? <View className={EXPANSION_CLASS}>{content}</View> : null}
    </View>
  )
}

/**
 * The two-line row, all of it the press. The chip lies over the first line's end as the press's
 * sibling, so the line holds its room, and a cell that doesn't fit beside it wraps under.
 */
export function PhoneRow({
  testID,
  onPress,
  firstLine,
  secondLine,
  actionId,
  showActionChip,
  sheet,
}: {
  testID: string
  onPress: () => void
  firstLine: ReactNode
  secondLine: ReactNode
  actionId?: string
  showActionChip: boolean
  sheet: ReactNode
}): ReactElement {
  return (
    <View testID={testID} className="border-b border-border">
      <Pressable
        role="button"
        accessibilityRole="button"
        onPress={onPress}
        className={PHONE_PRESS_CLASS}
      >
        <View className="flex-row items-start gap-1">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1">{firstLine}</View>
          {showActionChip ? <ActionIdChipRoom actionId={actionId} /> : null}
        </View>
        {secondLine}
      </Pressable>
      {showActionChip ? (
        <View
          className="absolute right-0 top-0 pr-row-x-sm pt-row-y-sm"
          // The placeholder is no control: a tap on it goes through to the row.
          style={actionId === undefined ? POINTER_EVENTS_NONE : POINTER_EVENTS_BOX_NONE}
        >
          <RowActionChip actionId={actionId} />
        </View>
      ) : null}
      {sheet}
    </View>
  )
}

/**
 * Keeps a Sheet `mounted` from its first open on, so a close still animates out, and closes it when
 * the hub is covered. One never opened isn't mounted.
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
