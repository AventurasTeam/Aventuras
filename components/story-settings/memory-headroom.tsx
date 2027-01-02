import type { ReactElement } from 'react'
import { View } from 'react-native'

import type { ModelRef } from '@/components/compounds/provider-model-picker'
import { InlineLink } from '@/components/ui/inline-link'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { useBranchLead } from '@/hooks/use-branch-lead'
import type { StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'

import type {
  BudgetRowsWarning,
  MemoryHeadroomState,
  MissingBaseline,
} from './memory-headroom-state'
import type { MemoryKnobsDraft } from './memory-knobs'
import type { StoryDefinitionState } from './panel-data'
import { useSetWindowPush } from './set-window'
import { useMemoryHeadroom } from './use-memory-headroom'

// Stands where the link goes, so a translator gets the sentence whole and places it freely.
const LINK_SLOT = '<link>'

function lineOf(state: MemoryHeadroomState): string {
  const { total } = state
  switch (state.kind) {
    case 'loading':
    case 'error':
      return t('storySettings:memory.headroom.total', { total })
    case 'fits':
    case 'peak':
    case 'over': {
      const { remaining, window } = state
      return t('storySettings:memory.headroom.remaining', { total, remaining, window })
    }
    case 'baselineOver':
      return t('storySettings:memory.headroom.remaining', {
        total,
        remaining: 0,
        window: state.window,
      })
    case 'unknownWindow':
      return typeof state.baseline === 'number'
        ? t('storySettings:memory.headroom.used', { total, baseline: state.baseline })
        : t('storySettings:memory.headroom.total', { total })
    case 'unconfigured':
      return typeof state.baseline === 'number'
        ? t('storySettings:memory.headroom.usedUnconfigured', { total, baseline: state.baseline })
        : t('storySettings:memory.headroom.totalUnconfigured', { total })
  }
}

/** What stands in for the baseline's figure, or null once there is one. */
function missingBaselineOf(state: MemoryHeadroomState): MissingBaseline | null {
  switch (state.kind) {
    case 'loading':
    case 'error':
      return state.kind
    case 'unknownWindow':
    case 'unconfigured':
      return typeof state.baseline === 'number' ? null : state.baseline
    default:
      return null
  }
}

function windowWarningOf(state: MemoryHeadroomState): { tag: string; body: string } | null {
  const overTag = t('storySettings:memory.headroom.overTag')
  switch (state.kind) {
    case 'peak':
      return {
        tag: t('storySettings:memory.headroom.peakTag'),
        body: t('storySettings:memory.headroom.peak', {
          threshold: state.threshold,
          remaining: state.remainingAtThreshold,
          over: state.overAtThreshold,
        }),
      }
    case 'over': {
      const { remaining, over } = state
      return { tag: overTag, body: t('storySettings:memory.headroom.over', { remaining, over }) }
    }
    case 'baselineOver': {
      const { baseline, window } = state
      return {
        tag: overTag,
        body: t('storySettings:memory.headroom.baselineOver', { baseline, window }),
      }
    }
    case 'error':
      return state.overWindow === null
        ? null
        : {
            tag: overTag,
            body: t('storySettings:memory.headroom.budgetsOver', { window: state.overWindow }),
          }
    default:
      return null
  }
}

function HeadroomWarning({
  testID,
  tag,
  body,
}: {
  testID: string
  tag: string
  body: string
}): ReactElement {
  return (
    <View testID={testID} className="gap-1">
      {/* Around the tag alone: a text sized to its content is as wide as its longest word. */}
      <View className="items-start">
        <Tag tone="warning">{tag}</Tag>
      </View>
      <Text size="xs" variant="muted">
        {body}
      </Text>
    </View>
  )
}

function UnknownWindowNote({ onSetWindow }: { onSetWindow: () => void }): ReactElement {
  const [before, after] = t('storySettings:memory.headroom.unknownWindow', {
    link: LINK_SLOT,
  }).split(LINK_SLOT)
  return (
    <Text size="sm" variant="muted">
      {before}
      <InlineLink size="sm" onPress={onSetWindow}>
        {t('storySettings:memory.headroom.setWindow')}
      </InlineLink>
      {after}
    </Text>
  )
}

export type MemoryHeadroomViewProps = {
  state: MemoryHeadroomState
  rowsWarnings: readonly BudgetRowsWarning[]
  onSetWindow: (ref: ModelRef) => void
}

/** The budgets' summary: what the window leaves, then the types with rows their budget can't seat. */
export function MemoryHeadroomView({
  state,
  rowsWarnings,
  onSetWindow,
}: MemoryHeadroomViewProps): ReactElement {
  const missing = missingBaselineOf(state)
  const windowWarning = windowWarningOf(state)
  return (
    <View testID="memory-headroom" className="gap-2">
      <View className="gap-1">
        <Text testID="memory-headroom-line" size="sm" className="font-medium">
          {lineOf(state)}
        </Text>
        {missing !== null ? (
          <Text size="sm" variant="muted">
            {t(`storySettings:memory.headroom.${missing}`)}
          </Text>
        ) : null}
        {state.kind === 'unknownWindow' ? (
          <UnknownWindowNote
            onSetWindow={() =>
              onSetWindow({ providerId: state.providerId, modelId: state.modelId })
            }
          />
        ) : null}
      </View>
      {windowWarning !== null ? (
        <HeadroomWarning testID="memory-headroom-warning" {...windowWarning} />
      ) : null}
      {rowsWarnings.map(({ type, budget, over, rows, largest }) => (
        <HeadroomWarning
          key={type}
          testID={`memory-budget-rows-${type}`}
          tag={t('storySettings:memory.headroom.rowsTag')}
          body={t(`storySettings:memory.headroom.rows.${type}`, {
            count: over,
            rows,
            budget,
            name: largest.name,
            tokens: largest.tokens,
          })}
        />
      ))}
    </View>
  )
}

export type MemoryHeadroomLineProps = {
  branchId: string | null
  settings: StorySettings
  definition: StoryDefinitionState
  draft: MemoryKnobsDraft
  /** The Memory tab is shown on a focused screen; only the lead is read otherwise. */
  active: boolean
}

/** The headroom line over a story's stored values and its Memory draft; it blocks no save. */
export function MemoryHeadroomLine({
  branchId,
  settings,
  definition,
  draft,
  active,
}: MemoryHeadroomLineProps): ReactElement | null {
  const { status: leadStatus, lead } = useBranchLead(branchId)
  const { state, rowsWarnings } = useMemoryHeadroom({
    branchId,
    settings,
    // The object itself: the hook reads again on a definition it hasn't seen.
    definition: definition.status === 'ok' ? definition.definition : null,
    leadId: leadStatus === 'failed' ? undefined : (lead?.id ?? null),
    draft,
    // Waits for the lead, or the first show would estimate twice. With no branch the lead is never
    // read, and the hook shows its error note whether active or not.
    active: active && leadStatus !== 'pending',
  })
  const onSetWindow = useSetWindowPush()
  return state === null ? null : (
    <MemoryHeadroomView state={state} rowsWarnings={rowsWarnings} onSetWindow={onSetWindow} />
  )
}
