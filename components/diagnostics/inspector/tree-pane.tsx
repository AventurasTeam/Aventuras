import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { Chip, type ChipTone } from '@/components/ui/chip'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore, RUN_OUTCOMES, type RunOutcome } from '@/lib/stores'

import { HubBranchPicker } from '../branch-picker'
import { FilterEmptyState } from '../filter-empty-state'
import type { Turn } from './group-turns'
import { pressTurns } from './press-turns'
import { treeItems } from './tree-items'
import { TurnTree } from './turn-tree'
import { clearOutcomes, toggleOutcome } from './turns-slot'
import type { BoundariesRead } from './use-turn-boundaries'

const OUTCOME_TONE: Readonly<Record<RunOutcome, ChipTone>> = {
  completed: 'success',
  aborted: 'warning',
  failed: 'danger',
}

function OutcomeFilter({ outcomes }: { outcomes: readonly RunOutcome[] }): ReactElement {
  const phone = useTier() === 'phone'
  return (
    <View className="flex-row flex-wrap items-center gap-2 px-3">
      <View
        role="group"
        aria-label={t('diagnostics:turns.filter.outcome')}
        className="shrink flex-row flex-wrap items-center gap-2"
      >
        <Text size="xs" variant="muted">
          {t('diagnostics:turns.filter.outcome')}
        </Text>
        {RUN_OUTCOMES.map((outcome) => (
          <Chip
            key={outcome}
            tone={OUTCOME_TONE[outcome]}
            selected={outcomes.includes(outcome)}
            onPress={() => pressTurns((slot) => toggleOutcome(slot, outcome))}
          >
            {t(`diagnostics:turns.outcomes.${outcome}`)}
          </Chip>
        ))}
      </View>
      {phone ? (
        // Unbounded, the trigger is as wide as its branch name on web and collapses on native.
        <View className="w-36">
          <HubBranchPicker size="xs" />
        </View>
      ) : null}
    </View>
  )
}

/** `visible` false while a pushed detail hides the pane on phone: the tree then takes no focus. */
export function TreePane({
  turns,
  read,
  visible,
}: {
  turns: readonly Turn[]
  read: BoundariesRead | null
  visible: boolean
}): ReactElement {
  const { outcomes, expandedTurns, selection, focusKey } = diagnosticsHubStore.useHub(
    (state) => state.slots.turns,
  )
  const items = useMemo(
    () => treeItems(turns, { outcomes, expandedTurns, selection }),
    [turns, outcomes, expandedTurns, selection],
  )

  let body: ReactElement
  if (turns.length === 0) {
    body = <FilterEmptyState title={t('diagnostics:turns.empty.branch')} />
  } else if (items.length === 0) {
    body = (
      <FilterEmptyState
        title={t('diagnostics:turns.empty.filters')}
        actions={[
          {
            label: t('diagnostics:turns.empty.clearFilter'),
            onPress: () => pressTurns(clearOutcomes),
          },
        ]}
      />
    )
  } else {
    body = (
      <View className="min-h-0 flex-1">
        {/* A list per branch: one list would carry its scroll offset to the next branch. */}
        <TurnTree
          key={turns[0]?.branchId}
          items={items}
          read={read}
          focusKey={visible ? focusKey : null}
        />
      </View>
    )
  }

  return (
    <View className="min-h-0 flex-1 gap-3 pt-3">
      <OutcomeFilter outcomes={outcomes} />
      {body}
    </View>
  )
}
