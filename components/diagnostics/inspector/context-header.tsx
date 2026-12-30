import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'

import { LABEL_SLACK } from '@/components/ui/android-label-slack'
import { Tag, type TagTone } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import type { TurnCapture } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import type { RunOutcome } from '@/lib/stores'
import { cn } from '@/lib/utils'

import { EMPTY_MARK, formatSessionDate, shortActionId } from '../format'
import type { Turn, TurnsScope } from './group-turns'
import {
  outcomeLabel,
  runDuration,
  runKindLabel,
  runTarget,
  turnLabel,
  type EntryLabel,
  type RunText,
} from './run-labels'
import type { BoundariesRead } from './use-turn-boundaries'

const OUTCOME_TONE: Readonly<Record<RunOutcome, TagTone>> = {
  completed: 'success',
  aborted: 'warning',
  failed: 'danger',
}

const LABEL_CLASS: Readonly<Record<EntryLabel['state'], string>> = {
  entry: 'text-fg-primary',
  pending: 'text-fg-muted',
  removed: 'italic text-fg-muted',
}

/** One field and the dot after it, which wrap as one. */
function Field({ last = false, children }: { last?: boolean; children: ReactNode }): ReactElement {
  return (
    <View className="max-w-full shrink flex-row items-center gap-2">
      {children}
      {last ? null : (
        <Text aria-hidden size="sm" variant="muted">
          ·
        </Text>
      )}
    </View>
  )
}

function TurnFields({ turn, read }: { turn: Turn; read: BoundariesRead | null }): ReactElement {
  const label = turnLabel(turn, read)
  return (
    <>
      <Field>
        <Text size="sm" className={cn('font-semibold', LABEL_CLASS[label.state])}>
          {`${label.text}${LABEL_SLACK}`}
        </Text>
      </Field>
      <Field>
        <Text size="sm" variant="secondary" className="font-mono">
          {`${formatSessionDate(turn.runs[0].startedAt)}${LABEL_SLACK}`}
        </Text>
      </Field>
      <Field last>
        <Text size="sm" variant="secondary">
          {`${t('diagnostics:turns.labels.runCount', { count: turn.runs.length })}${LABEL_SLACK}`}
        </Text>
      </Field>
    </>
  )
}

function TargetField({ target }: { target: RunText }): ReactElement | null {
  switch (target.kind) {
    case 'none':
      return null
    case 'entry':
      return (
        <Field>
          <Text
            size="sm"
            accessibilityLabel={target.label.text}
            className={LABEL_CLASS[target.label.state]}
          >
            {`→ ${target.label.text}${LABEL_SLACK}`}
          </Text>
        </Field>
      )
    case 'text':
    case 'reason':
      // The mark of a run whose entry is still to come names no target.
      return target.text === EMPTY_MARK ? null : (
        <Field>
          <Text size="sm">{`${target.text}${LABEL_SLACK}`}</Text>
        </Field>
      )
  }
}

function RunFields({ run, read }: { run: TurnCapture; read: BoundariesRead | null }): ReactElement {
  const target = runTarget(run, read)
  return (
    <>
      <Field>
        <Text size="sm" className="font-semibold">
          {`${runKindLabel(run.kind)}${LABEL_SLACK}`}
        </Text>
      </Field>
      <Field>
        <Text
          size="sm"
          variant="secondary"
          accessibilityLabel={t('diagnostics:parts.actionId.label', { id: run.actionId })}
          className="font-mono"
        >
          {`${shortActionId(run.actionId)}${LABEL_SLACK}`}
        </Text>
      </Field>
      <Field>
        <Tag tone={run.outcome === undefined ? 'default' : OUTCOME_TONE[run.outcome]}>
          {outcomeLabel(run)}
        </Tag>
      </Field>
      {/* Keyed: Android would go on speaking the last run's label
          (lessons-learned/android-keeps-a-dropped-label.md). */}
      <TargetField key={target.kind} target={target} />
      <Field>
        <Text size="sm" variant="secondary" className="font-mono">
          {`${formatSessionDate(run.startedAt)}${LABEL_SLACK}`}
        </Text>
      </Field>
      <Field last>
        <Text
          size="sm"
          variant="secondary"
          // The placeholder of a run in flight, whose tag already says so.
          aria-hidden={run.endedAt === undefined ? true : undefined}
          className="font-mono"
        >
          {`${runDuration(run)}${LABEL_SLACK}`}
        </Text>
      </Field>
    </>
  )
}

/** What the pane below shows, whatever the tree's filter hides. */
export function ContextHeader({
  scope,
  read,
}: {
  scope: TurnsScope
  read: BoundariesRead | null
}): ReactElement {
  return (
    <View
      testID="diagnostics-context-header"
      className="flex-row flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-row-x-sm py-row-y-sm"
    >
      {scope.kind === 'turn' ? (
        <TurnFields turn={scope.turn} read={read} />
      ) : (
        <RunFields run={scope.run} read={read} />
      )}
    </View>
  )
}
