import type { ReactElement, ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { formatEntryRef } from '@/lib/entry-refs'
import { byteSizeLabel, t } from '@/lib/i18n'
import type { CaptureColumns, CaptureSummary } from '@/lib/probe'
import { oneLine } from '@/lib/text'
import { cn } from '@/lib/utils'

import { excerptLabel } from './excerpt-label'
import { stageLabel } from './stage-label'
import { formatCaptureTime } from '../format'

type CaptureCardProps = {
  row: CaptureColumns
  /** `Not in the story now`. */
  tagged: boolean
  nowMs: number
  /** Called by a readable card's press. */
  onOpen: () => void
  /** Called by an unreadable card's `Delete`. */
  onDelete: () => void
}

type UnreadableState = Exclude<CaptureColumns['summary'], { state: 'readable' }>['state']

const CARD_CLASS = 'overflow-hidden rounded-md border border-border bg-bg-raised'
// An edge and no tint: danger text on the danger tint falls under 4.5:1 in the default light theme.
const FAILED_EDGE_CLASS = 'border-l-[3px] border-l-danger'
const PADDING_CLASS = 'px-row-x-md py-row-y-md'
const POINTER_CLASS = 'flex-row flex-wrap items-center gap-x-1.5 gap-y-1'
// An inset ring: the card clips an outside one.
const PRESS_CLASS = cn(
  'gap-1 active:bg-tint-press',
  PADDING_CLASS,
  Platform.select({
    web: 'cursor-pointer outline-none transition-colors hover:bg-tint-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring',
  }),
)

function modeLabel(mode: CaptureColumns['captureMode']): string {
  return t(`diagnostics:probe.list.card.mode.${mode}`)
}

/** Canon's fixed order. */
function seatedLine({ entities, lore, happenings, threads, chapters }: CaptureSummary['seated']) {
  return [
    t('diagnostics:probe.list.card.seated.entities', { count: entities }),
    t('diagnostics:probe.list.card.seated.lore', { count: lore }),
    t('diagnostics:probe.list.card.seated.happenings', { count: happenings }),
    t('diagnostics:probe.list.card.seated.threads', { count: threads }),
    t('diagnostics:probe.list.card.seated.chapters', { count: chapters }),
  ].join(' · ')
}

function budgetLine(summary: CaptureSummary): string {
  const spent = t('diagnostics:probe.list.card.budget', {
    used: summary.tokens_used,
    total: summary.tokens_budgeted,
  })
  if (summary.skipped_for_budget === 0) return spent
  const skipped = t('diagnostics:probe.list.card.skipped', { count: summary.skipped_for_budget })
  return [spent, skipped].join(' · ')
}

/** Null for a capture whose retrieval didn't fail. */
function failureLine(row: CaptureColumns, summary: CaptureSummary): string | null {
  if (row.failureReason === null || summary.failure_stage === null) return null
  return t(`diagnostics:probe.list.card.failed.${row.failureReason}`, {
    stage: stageLabel(summary.failure_stage),
    detail: oneLine(summary.failure_detail),
  })
}

/** A card with a label of its own is named by that alone, so what a mark says has to be in it. */
function cardName(name: string, details: readonly (string | null)[]): string {
  return details
    .filter((detail) => detail !== null)
    .reduce((so, detail) => t('diagnostics:probe.list.card.nameWith', { name: so, detail }), name)
}

/** One part of the pointer line and the dot after it, which wrap as one. */
function Part({ last = false, children }: { last?: boolean; children: ReactNode }): ReactElement {
  return (
    <View className="max-w-full shrink flex-row items-center gap-1.5">
      {children}
      {last ? null : (
        <Text aria-hidden size="xs" variant="muted">
          ·
        </Text>
      )}
    </View>
  )
}

function ModeMark({ mode }: { mode: CaptureColumns['captureMode'] }): ReactElement {
  const label = modeLabel(mode)
  if (mode === 'light') {
    return (
      <Text size="xs" variant="secondary">
        {`${label}${LABEL_SLACK}`}
      </Text>
    )
  }
  return (
    <View collapsable={false}>
      <Tag tone="info">{label}</Tag>
    </View>
  )
}

/** What a row says without its summary. */
function ColumnParts({ row, nowMs }: { row: CaptureColumns; nowMs: number }): ReactElement {
  return (
    <>
      <Part>
        <Text size="xs" variant="secondary" className="font-mono">
          {`${formatCaptureTime(row.capturedAt, nowMs)}${LABEL_SLACK}`}
        </Text>
      </Part>
      <Part>
        <ModeMark mode={row.captureMode} />
      </Part>
      <Part last>
        <Text size="xs" variant="secondary">
          {`${byteSizeLabel(row.storedSize)}${LABEL_SLACK}`}
        </Text>
      </Part>
    </>
  )
}

function ReadableCard({
  row,
  summary,
  tagged,
  nowMs,
  onOpen,
}: Omit<CaptureCardProps, 'onDelete'> & { summary: CaptureSummary }): ReactElement {
  const entry = formatEntryRef(summary.entry_number)
  const tag = tagged ? t('diagnostics:probe.list.card.tag') : null
  const failure = failureLine(row, summary)
  const words = excerptLabel(summary.action_excerpt)
  const excerpt = words === '' ? null : t('diagnostics:probe.list.card.excerpt', { text: words })
  const name = t('diagnostics:probe.list.card.name', {
    entry,
    time: formatCaptureTime(row.capturedAt, nowMs),
    mode: modeLabel(row.captureMode),
  })
  return (
    <View className={cn(CARD_CLASS, failure !== null && FAILED_EDGE_CLASS)}>
      <Pressable
        role="button"
        accessibilityRole="button"
        accessibilityLabel={cardName(name, [excerpt, tag, failure])}
        onPress={onOpen}
        className={PRESS_CLASS}
      >
        <View className={POINTER_CLASS}>
          <Part>
            <Text size="sm" className="font-medium">
              {`${t('diagnostics:probe.list.card.pointer', {
                chapter: summary.chapter_number,
                entry,
              })}${LABEL_SLACK}`}
            </Text>
          </Part>
          <ColumnParts row={row} nowMs={nowMs} />
          {tag !== null ? (
            <View collapsable={false}>
              <Tag>{tag}</Tag>
            </View>
          ) : null}
        </View>
        {excerpt !== null ? (
          <Text size="sm" numberOfLines={1}>
            {excerpt}
          </Text>
        ) : null}
        {failure !== null ? (
          <Text size="xs" numberOfLines={1} className="text-danger">
            {failure}
          </Text>
        ) : (
          <>
            <Text size="xs" variant="secondary">
              {seatedLine(summary.seated)}
            </Text>
            <Text size="xs" variant="secondary">
              {budgetLine(summary)}
            </Text>
          </>
        )}
      </Pressable>
    </View>
  )
}

function unreadableLine(state: UnreadableState): string {
  return state === 'older-version'
    ? t('diagnostics:probe.list.card.unreadable.olderVersion')
    : t('diagnostics:probe.list.card.unreadable.damaged')
}

function UnreadableCard({
  row,
  state,
  nowMs,
  onDelete,
}: Pick<CaptureCardProps, 'row' | 'nowMs' | 'onDelete'> & {
  state: UnreadableState
}): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <View className={cn(CARD_CLASS, PADDING_CLASS, 'flex-row items-center gap-3')}>
      <View className="min-w-0 flex-1 gap-1">
        <View className={POINTER_CLASS}>
          <ColumnParts row={row} nowMs={nowMs} />
        </View>
        <Text size="sm" variant="secondary">
          {unreadableLine(state)}
        </Text>
      </View>
      <Button
        variant="secondary"
        size="sm"
        onPress={onDelete}
        // Several cards can offer `Delete`: the time says which capture this one takes.
        accessibilityLabel={t('diagnostics:probe.list.card.deleteName', {
          time: formatCaptureTime(row.capturedAt, nowMs),
        })}
        // touch.md → Touch-target floor.
        className={cn(phone && 'min-h-touch')}
      >
        <Text className="text-danger">
          {`${t('diagnostics:probe.list.card.delete')}${LABEL_SLACK}`}
        </Text>
      </Button>
    </View>
  )
}

/** One capture in the list: a press that opens it, or for an unreadable one its `Delete` alone. */
export function CaptureCard({
  row,
  tagged,
  nowMs,
  onOpen,
  onDelete,
}: CaptureCardProps): ReactElement {
  const { summary } = row
  if (summary.state !== 'readable') {
    return <UnreadableCard row={row} state={summary.state} nowMs={nowMs} onDelete={onDelete} />
  }
  return (
    <ReadableCard
      row={row}
      summary={summary.summary}
      tagged={tagged}
      nowMs={nowMs}
      onOpen={onOpen}
    />
  )
}
