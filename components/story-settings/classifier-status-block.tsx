import type { ReactElement } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Text } from '@/components/ui/text'
import { useMinuteNow } from '@/hooks/use-minute-now'
import { useTier } from '@/hooks/use-tier'
import type { StorySettings } from '@/lib/db'
import { formatEntryRef } from '@/lib/entry-refs'
import { relativeTimeLabel, t } from '@/lib/i18n'

import {
  failedReasonText,
  runNowState,
  type ClassifierPanelState,
  type RunNowState,
} from './classifier-panel'
import { useClassifierPanel } from './use-classifier-panel'
import { useRunClassifierNow } from './use-run-classifier-now'

type IdleState = Extract<ClassifierPanelState, { kind: 'idle' }>
type FailedState = Extract<ClassifierPanelState, { kind: 'failed' }>

function lastRunCopy({ lastRunAt, readThrough }: IdleState, nowMs: number): string {
  const time = lastRunAt === null ? null : relativeTimeLabel(lastRunAt, nowMs)
  const entry = readThrough === null ? null : formatEntryRef(readThrough)
  if (time !== null && entry !== null) {
    return t('storySettings:memory.classifier.status.lastRunThrough', { time, entry })
  }
  if (time !== null) return t('storySettings:memory.classifier.status.lastRun', { time })
  if (entry !== null) return t('storySettings:memory.classifier.status.readThrough', { entry })
  return t('storySettings:memory.classifier.status.never')
}

function idleCopy(state: IdleState, nowMs: number): string {
  const lastRun = lastRunCopy(state, nowMs)
  if (state.waiting === 0) return lastRun
  const waiting = t('storySettings:memory.classifier.status.waiting', { count: state.waiting })
  return `${lastRun} ${waiting}`
}

function failedCopy(stored: string | null): string {
  const reason = stored === null ? null : failedReasonText(stored)
  return reason === null
    ? t('storySettings:memory.classifier.status.failedNoReason')
    : t('storySettings:memory.classifier.status.failed', { reason })
}

function FailedLines({ reason, owed }: FailedState): ReactElement {
  return (
    <View className="gap-1">
      <Text size="sm" className="text-warning" numberOfLines={3}>
        {failedCopy(reason)}
      </Text>
      {/* Its own Text: under the reason's clamp a long error would hide it. */}
      {owed ? (
        <Text size="sm" className="text-warning">
          {t('storySettings:memory.classifier.status.runsAgain')}
        </Text>
      ) : null}
    </View>
  )
}

function StatusLine({
  state,
  nowMs,
}: {
  state: ClassifierPanelState
  nowMs: number
}): ReactElement | null {
  switch (state.kind) {
    case 'loading':
      return null
    case 'unreadable':
      return (
        <Text size="sm" variant="muted">
          {t('storySettings:memory.classifier.status.unreadable')}
        </Text>
      )
    case 'running':
      return <Text size="sm">{t('chrome.memoryBanner.updating')}</Text>
    case 'held':
      return (
        <Text size="sm" className="text-warning">
          {t('storySettings:memory.classifier.status.held')}
        </Text>
      )
    case 'failed':
      return <FailedLines {...state} />
    case 'idle':
      return <Text size="sm">{idleCopy(state, nowMs)}</Text>
  }
}

export type ClassifierStatusBlockViewProps = {
  state: ClassifierPanelState
  runNow: RunNowState
  onRunNow: () => void
  /** What the last run's time is worded against. */
  nowMs: number
}

/** classifier.md → Status block, over the button of Manual override. */
export function ClassifierStatusBlockView({
  state,
  runNow,
  onRunNow,
  nowMs,
}: ClassifierStatusBlockViewProps): ReactElement {
  // touch.md → Touch-target floor.
  const buttonClass = useTier() === 'phone' ? 'h-touch' : undefined
  return (
    <View testID="classifier-status-block" className="gap-2">
      <Heading level={4} size="sm">
        {t('storySettings:memory.classifier.status.heading')}
      </Heading>
      <StatusLine state={state} nowMs={nowMs} />
      <View className="flex-row">
        <Button
          variant="secondary"
          size="sm"
          className={buttonClass}
          disabled={runNow.disabled}
          disabledReason={runNow.reason}
          onPress={onRunNow}
        >
          <Text>{`${t('storySettings:memory.classifier.runNow.label')}${LABEL_SLACK}`}</Text>
        </Button>
      </View>
    </View>
  )
}

export type ClassifierStatusBlockProps = {
  branchId: string
  settings: StorySettings
  /** The Memory tab is shown: every tab's panel stays mounted. */
  active: boolean
  openOnBranch: boolean
  editBlocked: boolean
  gateReason: string | undefined
}

export function ClassifierStatusBlock({
  branchId,
  settings,
  active,
  openOnBranch,
  editBlocked,
  gateReason,
}: ClassifierStatusBlockProps): ReactElement {
  const state = useClassifierPanel({ branchId, settings, active })
  const { starting, press } = useRunClassifierNow(branchId)
  const nowMs = useMinuteNow()
  return (
    <ClassifierStatusBlockView
      state={state}
      runNow={runNowState({ panel: state.kind, openOnBranch, editBlocked, gateReason, starting })}
      onRunNow={press}
      nowMs={nowMs}
    />
  )
}
