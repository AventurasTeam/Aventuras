import type { ReactElement, ReactNode } from 'react'
import { useWindowDimensions, View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { TextLink } from '@/components/ui/text-link'
import { useTier } from '@/hooks/use-tier'
import type { StorySettings } from '@/lib/db'
import { formatEntryRef } from '@/lib/entry-refs'
import { t } from '@/lib/i18n'
import {
  RECORD_COUNTED_TURNS,
  type PiggybackRecordData,
  type PiggybackRecordFellBack,
  type PiggybackRecordLine,
  type RecordTurnCut,
} from '@/lib/piggyback'
import { cn } from '@/lib/utils'

import { usePiggybackRecord } from './use-piggyback-record'

const CUT_COPY = {
  'max-output': 'storySettings:memory.classifier.record.cut.maxOutput',
  window: 'storySettings:memory.classifier.record.cut.window',
  unknown: 'storySettings:memory.classifier.record.cut.unknown',
  interrupted: 'storySettings:memory.classifier.record.cut.interrupted',
  'content-filter': 'storySettings:memory.classifier.record.cut.contentFilter',
  'in-block': 'storySettings:memory.classifier.record.cut.inBlock',
} as const satisfies Record<RecordTurnCut, string>

// At 1.3 the narrowest tablet (640 px) leaves an id about ten characters beside the widest counts.
const STACKED_COUNTS_ABOVE_FONT_SCALE = 1.2

function countsCopy({ parsed, fellBack, cutOff }: PiggybackRecordLine): string {
  const counts: string[] = []
  if (parsed > 0) {
    counts.push(t('storySettings:memory.classifier.record.parsed', { count: parsed }))
  }
  if (fellBack > 0) {
    counts.push(t('storySettings:memory.classifier.record.fellBack', { count: fellBack }))
  }
  if (cutOff > 0) {
    counts.push(t('storySettings:memory.classifier.record.cutOff', { count: cutOff }))
  }
  return counts.join(' · ')
}

/** Two Texts, so a long model id truncates and its counts never do. */
function ModelLine({ line }: { line: PiggybackRecordLine }): ReactElement {
  const { fontScale } = useWindowDimensions()
  // Beside its counts on a phone, a vendor's id is cut before the part that names the model.
  const isPhone = useTier() === 'phone'
  const stacked = isPhone || fontScale > STACKED_COUNTS_ABOVE_FONT_SCALE
  const model = line.model ?? t('storySettings:memory.classifier.record.unknownModel')
  const counts = countsCopy(line)
  return (
    <View className={stacked ? undefined : 'flex-row gap-x-1'}>
      <Text size="sm" className={cn('font-medium', !stacked && 'min-w-0 shrink')} numberOfLines={1}>
        {`${model}${LABEL_SLACK}`}
      </Text>
      <Text size="sm" className={stacked ? undefined : 'shrink-0'}>
        {`${stacked ? counts : `· ${counts}`}${LABEL_SLACK}`}
      </Text>
    </View>
  )
}

function FellBackTurn({
  turn,
  onOpenEntry,
}: {
  turn: PiggybackRecordFellBack
  onOpenEntry: (entryId: string) => void
}): ReactElement {
  const fields = turn.fields.join(', ')
  const what = turn.cut === null ? fields : `${fields} · ${t(CUT_COPY[turn.cut])}`
  return (
    <View className="flex-row flex-wrap items-center gap-x-1">
      <Text size="xs" className="shrink">{`${what} ·${LABEL_SLACK}`}</Text>
      <TextLink
        size="xs"
        label={formatEntryRef(turn.position)}
        onPress={() => onOpenEntry(turn.entryId)}
      />
    </View>
  )
}

function RecordBox({ children }: { children: ReactNode }): ReactElement {
  return (
    <View testID="piggyback-record" className="gap-1">
      <Heading level={4} size="sm">
        {t('storySettings:memory.classifier.record.heading')}
      </Heading>
      {children}
    </View>
  )
}

function RecordNote({ children }: { children: string }): ReactElement {
  return (
    <RecordBox>
      <Text size="sm" variant="muted">
        {children}
      </Text>
    </RecordBox>
  )
}

export type PiggybackRecordViewProps = {
  /** Null until a read lands. */
  record: PiggybackRecordData | null
  failed: boolean
  /** The stored mode, never an unsaved toggle. */
  mode: StorySettings['piggybackMode']
  onOpenEntry: (entryId: string) => void
}

/** classifier.md → Piggyback record. */
export function PiggybackRecordView({
  record,
  failed,
  mode,
  onOpenEntry,
}: PiggybackRecordViewProps): ReactElement | null {
  if (failed) return <RecordNote>{t('storySettings:memory.classifier.record.failed')}</RecordNote>
  if (record === null) return null
  if (record.lines.length === 0) {
    return mode === 'on' ? (
      <RecordNote>{t('storySettings:memory.classifier.record.noneYet')}</RecordNote>
    ) : null
  }
  return (
    <RecordBox>
      {record.lines.map((line) => (
        // A model's id is never empty, so '' keys the line of turns that recorded none.
        <ModelLine key={line.model ?? ''} line={line} />
      ))}
      {record.fellBack.length === 0 ? null : (
        <View>
          <Text size="xs" variant="muted">
            {t('storySettings:memory.classifier.record.fellBackHeading')}
          </Text>
          {record.fellBack.map((turn) => (
            <FellBackTurn key={turn.entryId} turn={turn} onOpenEntry={onOpenEntry} />
          ))}
        </View>
      )}
      {record.lines.some(({ cutOff }) => cutOff > 0) ? (
        <Text size="xs" variant="muted">
          {t('storySettings:memory.classifier.record.cutOffNote')}
        </Text>
      ) : null}
      <Text size="xs" variant="muted">
        {t('storySettings:memory.classifier.record.footnote', { count: RECORD_COUNTED_TURNS })}
      </Text>
    </RecordBox>
  )
}

export type PiggybackRecordProps = {
  branchId: string
  mode: StorySettings['piggybackMode']
  /** The Memory tab is shown: every tab's panel stays mounted. */
  active: boolean
  onOpenEntry: (entryId: string) => void
}

export function PiggybackRecord({
  branchId,
  mode,
  active,
  onOpenEntry,
}: PiggybackRecordProps): ReactElement | null {
  const { data, failed } = usePiggybackRecord({ branchId, active })
  return <PiggybackRecordView record={data} failed={failed} mode={mode} onOpenEntry={onOpenEntry} />
}
