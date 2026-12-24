import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { FadeIn } from 'react-native-reanimated'

import { JSONViewer } from '@/components/compounds/json-viewer'
import type { ChipTone } from '@/components/ui/chip'
import { NativeOnlyAnimatedView } from '@/components/ui/native-only-animated-view'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import type { HttpCall } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'

import { formatClock, formatDuration, statusBucket } from '../format'
import { PulseDot } from '../pulse-dot'
import { PhoneRow, RowControls, RowDisclosure, TIME_CLASS, useRowSheet } from '../row-disclosure'
import { RowChip, RowText } from '../row-text'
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

const METHOD_CLASS = 'shrink-0 font-mono font-normal'
const URL_CLASS = 'min-w-0 flex-1 font-mono text-xs font-normal text-fg-primary'
const DURATION_CLASS = 'shrink-0 text-right font-mono font-normal'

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
        <RowChip tone="danger">{t('diagnostics:calls.status.err')}</RowChip>
      </View>
    )
  }
  const code = String(call.status)
  return (
    <View collapsable={false} role="img" accessibilityLabel={code}>
      <RowChip tone={codeTone(call.status)}>{code}</RowChip>
    </View>
  )
}

/** Web's fade, its class dropped once it has run: showing a covered hub again would restart it. */
function WebFadeIn({ active, children }: { active: boolean; children: ReactNode }): ReactElement {
  const ref = useRef<View>(null)
  const [ended, setEnded] = useState(false)
  const fading = Platform.OS === 'web' && active && !ended
  useEffect(() => {
    if (!fading) return undefined
    // RN-Web's View passes no animation events on, but its ref is the DOM node.
    const node = ref.current as unknown as HTMLElement
    const end = () => setEnded(true)
    node.addEventListener('animationend', end)
    return () => node.removeEventListener('animationend', end)
  }, [fading])
  return (
    <View ref={ref} className={cn(fading && 'animate-fade-in')}>
      {children}
    </View>
  )
}

function StatusSlot({ call }: { call: HttpCall }): ReactElement {
  // Fade only on a change seen while mounted: rows mounting as the list scrolls don't flash.
  const [stateAtMount] = useState(call.state)
  const fade = call.state !== stateAtMount
  return (
    // The chip's height in every state, so a call that completes doesn't grow its row. In px: `ERR`
    // at the widest density outgrows a rem width on native, where a rem is 14.
    <View className="h-control-xs w-[56px] shrink-0 items-center justify-center">
      <NativeOnlyAnimatedView
        key={call.state}
        entering={fade ? FadeIn.duration(STATUS_FADE_MS) : undefined}
      >
        <WebFadeIn active={fade}>
          <StatusMark call={call} />
        </WebFadeIn>
      </NativeOnlyAnimatedView>
    </View>
  )
}

function DurationCell({ call, width }: { call: HttpCall; width: string }): ReactElement {
  if (call.state === 'in_flight') {
    return (
      <RowText variant="muted" aria-hidden className={cn(DURATION_CLASS, width)}>
        {IN_FLIGHT_DURATION}
      </RowText>
    )
  }
  const duration = formatDuration(call.durationMs)
  // A streamed mobile call completed at its headers: its duration is time to headers.
  const toHeaders = call.state === 'completed' && call.bodyCaptured === false
  return (
    <ReasonTooltip reason={toHeaders ? t('diagnostics:calls.timeToHeaders') : undefined}>
      <RowText
        variant={toHeaders ? 'muted' : 'secondary'}
        accessibilityLabel={
          toHeaders ? t('diagnostics:calls.timeToHeadersLabel', { duration }) : undefined
        }
        className={cn(DURATION_CLASS, width, toHeaders && 'italic')}
      >
        {duration}
      </RowText>
    </ReasonTooltip>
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
    <RowDisclosure
      testID={CALL_ROW_TEST_ID}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      cells={
        <>
          <RowText variant="muted" className={TIME_CLASS}>
            {formatClock(call.startedAt)}
          </RowText>
          <RowText variant="secondary" className={cn(METHOD_CLASS, 'w-12')}>
            {call.method}
          </RowText>
          <Text numberOfLines={1} className={URL_CLASS}>
            {hostAndPath(call.url)}
          </Text>
          <StatusSlot call={call} />
          <DurationCell call={call} width="w-14" />
        </>
      }
      beside={
        <RowControls
          actionId={call.actionId}
          showActionChip={showActionChip}
          trailingAction={trailingAction}
        />
      }
      content={<CallLogExpansion call={call} />}
    />
  )
}

function PhoneCallRow({
  call,
  expanded,
  onExpandedChange,
  showActionChip,
  sheetAction,
}: CallLogRowProps): ReactElement {
  const sheet = useRowSheet(expanded, onExpandedChange)
  return (
    <PhoneRow
      testID={CALL_ROW_TEST_ID}
      onPress={() => onExpandedChange(true)}
      firstLine={
        <>
          {/* Sized to clear the chip on the narrowest phone, 320 px, at the widest density. */}
          <RowText variant="muted" className={TIME_CLASS}>
            {formatClock(call.startedAt)}
          </RowText>
          <RowText variant="secondary" className={cn(METHOD_CLASS, 'w-11')}>
            {call.method}
          </RowText>
          <StatusSlot call={call} />
          <DurationCell call={call} width="w-12" />
        </>
      }
      secondLine={<Text className="font-mono text-xs font-normal text-fg-primary">{call.url}</Text>}
      actionId={call.actionId}
      showActionChip={showActionChip}
      sheet={
        sheet.mounted ? (
          <JSONViewer
            open={sheet.open}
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
        ) : null
      }
    />
  )
}

/** One HTTP call: an expandable row on tablet and desktop, a press that opens a Sheet on phone. */
export function CallLogRow(props: CallLogRowProps): ReactElement {
  const tier = useTier()
  return tier === 'phone' ? <PhoneCallRow {...props} /> : <WideCallRow {...props} />
}
