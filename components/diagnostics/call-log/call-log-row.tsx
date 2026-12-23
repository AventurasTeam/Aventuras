import { ChevronDown } from 'lucide-react-native'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { FadeIn } from 'react-native-reanimated'

import { JSONViewer } from '@/components/compounds/json-viewer'
import { Chip, type ChipTone } from '@/components/ui/chip'
import { Icon } from '@/components/ui/icon'
import { NativeOnlyAnimatedView } from '@/components/ui/native-only-animated-view'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { useTier } from '@/hooks/use-tier'
import { db } from '@/lib/db'
import type { HttpCall } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { ActionIdChip } from '../action-id-chip'
import { formatClock, formatDuration, statusBucket } from '../format'
import { PulseDot } from '../pulse-dot'
import { CallLogExpansion } from './call-log-expansion'
import { statusBucketTone } from './call-log-model'

export type CallLogRowProps = {
  call: HttpCall
  /** Inline on tablet and desktop; the Raw JSON viewer Sheet on phone. */
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  showActionChip: boolean
  /** Beside the trigger on tablet and desktop; on phone the same action is `sheetAction`. */
  trailingAction?: ReactNode
  /** One header action in the phone Sheet; a press closes the Sheet first. */
  sheetAction?: { label: string; onPress: () => void }
}

const CALL_ROW_TEST_ID = 'diagnostics-call-row'
const IN_FLIGHT_DURATION = '——'
const STATUS_FADE_MS = 200

// Inset rings: the list a row sits in clips an outside one.
const TRIGGER_CLASS = cn(
  'min-w-0 flex-1 flex-row items-center gap-3 rounded-sm px-row-x-sm py-row-y-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
const PHONE_PRESS_CLASS = cn(
  'min-w-0 flex-1 gap-1 py-row-y-sm pl-row-x-sm active:bg-tint-press',
  Platform.select({
    web: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)
const TIME_CLASS = 'w-16 shrink-0 font-mono text-xs font-normal text-fg-muted'
const METHOD_CLASS = 'w-12 shrink-0 font-mono text-xs font-normal text-fg-secondary'
const URL_CLASS = 'min-w-0 flex-1 font-mono text-xs font-normal text-fg-primary'
const DURATION_CLASS = 'shrink-0 text-right font-mono text-xs font-normal'
// Fixed, and wider than any chip at any density: the URL column would take up each chip's difference
// and the columns before it would shift from row to row.
const CHIP_COLUMN_CLASS = 'w-20 shrink-0 items-end'
const EXPANSION_CLASS = 'pb-row-y-md pl-12 pr-row-x-sm'

/** Null with no host to read: a URL typed without its scheme can parse with an empty one. */
function parsedUrl(url: string): URL | null {
  try {
    const parsed = new URL(url)
    return parsed.host === '' ? null : parsed
  } catch {
    return null
  }
}

function hostAndPath(url: string): string {
  const parsed = parsedUrl(url)
  return parsed === null ? url : `${parsed.host}${parsed.pathname}`
}

function codeTone(status: number): ChipTone {
  const bucket = statusBucket(status)
  return bucket === null ? 'neutral' : statusBucketTone(bucket)
}

/**
 * The row's one element named by its state. A failed call reads ERR whatever status it holds.
 * `collapsable={false}`, never `accessible`: Fabric keeps the label, and the press it sits in reads
 * it (lessons-learned/android-flattens-labelled-views.md).
 */
function StatusMark({ call }: { call: HttpCall }): ReactElement {
  if (call.state === 'in_flight') {
    return <PulseDot size="md" accessibilityLabel={t('diagnostics:calls.status.inFlight')} />
  }
  if (call.state === 'failed') {
    return (
      <View
        collapsable={false}
        role="img"
        accessibilityLabel={t('diagnostics:calls.status.failed')}
      >
        <Chip tone="danger">{t('diagnostics:calls.status.err')}</Chip>
      </View>
    )
  }
  const code = String(call.status)
  return (
    <View collapsable={false} role="img" accessibilityLabel={code}>
      <Chip tone={codeTone(call.status)}>{code}</Chip>
    </View>
  )
}

function StatusSlot({ call }: { call: HttpCall }): ReactElement {
  // Fade only on a change seen while mounted: rows mounting as the list scrolls don't flash.
  const [stateAtMount] = useState(call.state)
  const fade = call.state !== stateAtMount
  return (
    // The chip's height in every state, so a call that completes doesn't grow its row.
    <View className="h-control-xs w-12 shrink-0 items-start justify-center">
      <NativeOnlyAnimatedView
        key={call.state}
        entering={fade ? FadeIn.duration(STATUS_FADE_MS) : undefined}
      >
        <View className={cn(fade && Platform.select({ web: 'animate-fade-in' }))}>
          <StatusMark call={call} />
        </View>
      </NativeOnlyAnimatedView>
    </View>
  )
}

function DurationCell({ call, width }: { call: HttpCall; width: string }): ReactElement {
  if (call.state === 'in_flight') {
    return (
      <Text aria-hidden className={cn(DURATION_CLASS, width, 'text-fg-muted')}>
        {IN_FLIGHT_DURATION}
      </Text>
    )
  }
  const duration = formatDuration(call.durationMs)
  // A streamed mobile call completed at its headers: its duration is time to headers.
  const toHeaders = call.state === 'completed' && call.bodyCaptured === false
  return (
    <ReasonTooltip reason={toHeaders ? t('diagnostics:calls.timeToHeaders') : undefined}>
      <Text
        accessibilityLabel={
          toHeaders ? t('diagnostics:calls.timeToHeadersLabel', { duration }) : undefined
        }
        className={cn(
          DURATION_CLASS,
          width,
          toHeaders ? 'italic text-fg-muted' : 'text-fg-secondary',
        )}
      >
        {duration}
      </Text>
    </ReasonTooltip>
  )
}

function CallActionChip({ call }: { call: HttpCall }): ReactElement {
  const actionId = call.actionId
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
function RowControls({
  call,
  showActionChip,
  trailingAction,
}: Pick<CallLogRowProps, 'call' | 'showActionChip' | 'trailingAction'>): ReactElement | null {
  if (!showActionChip && trailingAction === undefined) return null
  return (
    <View className="shrink-0 flex-row items-center gap-1">
      {showActionChip ? (
        <View className={CHIP_COLUMN_CLASS}>
          <CallActionChip call={call} />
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

type DisclosureProps = {
  expanded: boolean
  onExpandedChange: (expanded: boolean) => void
  /** The trigger's cells, after the chevron. */
  cells: ReactNode
  beside: ReactNode
  content: ReactNode
}

function RowDisclosure({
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

function WideCallRow({
  call,
  expanded,
  onExpandedChange,
  showActionChip,
  trailingAction,
}: CallLogRowProps): ReactElement {
  return (
    <View testID={CALL_ROW_TEST_ID} className="border-b border-border">
      <RowDisclosure
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        cells={
          <>
            <Text className={TIME_CLASS}>{formatClock(call.startedAt)}</Text>
            <Text className={METHOD_CLASS}>{call.method}</Text>
            <Text numberOfLines={1} className={URL_CLASS}>
              {hostAndPath(call.url)}
            </Text>
            <StatusSlot call={call} />
            <DurationCell call={call} width="w-14" />
          </>
        }
        beside={
          <RowControls
            call={call}
            showActionChip={showActionChip}
            trailingAction={trailingAction}
          />
        }
        content={<CallLogExpansion call={call} />}
      />
    </View>
  )
}

function PhoneCallRow({
  call,
  expanded,
  onExpandedChange,
  showActionChip,
  sheetAction,
}: CallLogRowProps): ReactElement {
  const focused = useIsRouteFocused()
  // Mounted from the first open on, so a close still animates out; a row never opened has none.
  const [viewerMounted, setViewerMounted] = useState(expanded)
  if (expanded && !viewerMounted) setViewerMounted(true)
  // lessons-learned/portaled-overlay-outlives-screen-focus.md: a covered hub's Sheet closes.
  useEffect(() => {
    if (expanded && !focused) onExpandedChange(false)
  }, [expanded, focused, onExpandedChange])
  return (
    <View
      testID={CALL_ROW_TEST_ID}
      className="flex-row items-start gap-2 border-b border-border pr-row-x-sm"
    >
      <Pressable
        role="button"
        accessibilityRole="button"
        onPress={() => onExpandedChange(true)}
        className={PHONE_PRESS_CLASS}
      >
        {/* Sized to clear the chip on the narrowest phone, 320 px. */}
        <View className="flex-row items-center gap-2">
          <Text className={TIME_CLASS}>{formatClock(call.startedAt)}</Text>
          <Text className={METHOD_CLASS}>{call.method}</Text>
          <StatusSlot call={call} />
          <DurationCell call={call} width="w-12" />
        </View>
        <Text className="font-mono text-xs font-normal text-fg-primary">{call.url}</Text>
      </Pressable>
      {showActionChip ? (
        <View className="shrink-0 pt-row-y-sm">
          <CallActionChip call={call} />
        </View>
      ) : null}
      {viewerMounted ? (
        <JSONViewer
          open={expanded && focused}
          onOpenChange={onExpandedChange}
          title={t('diagnostics:calls.sheetTitle', {
            method: call.method,
            host: parsedUrl(call.url)?.host ?? call.url,
            time: formatClock(call.startedAt),
          })}
          editHint={false}
          headerAction={sheetAction}
        >
          <CallLogExpansion call={call} />
        </JSONViewer>
      ) : null}
    </View>
  )
}

/** One HTTP call: an expandable row on tablet and desktop, a press that opens a Sheet on phone. */
export function CallLogRow(props: CallLogRowProps): ReactElement {
  const tier = useTier()
  return tier === 'phone' ? <PhoneCallRow {...props} /> : <WideCallRow {...props} />
}
