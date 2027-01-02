import { type ReactElement } from 'react'
import { View } from 'react-native'

import { headroomWindowOf } from '@/components/story-settings/memory-headroom-state'
import type { MemoryKnobsDraft } from '@/components/story-settings/memory-knobs'
import { Tag } from '@/components/ui/tag'
import { Text } from '@/components/ui/text'
import { modelConfigOf } from '@/lib/ai'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { budgetsSummaryState } from './story-defaults-draft'

/** The budgets' total against the default narrative model's window; it warns and blocks no save. */
export function StoryDefaultsBudgetsSummary({
  draft,
}: {
  draft: Pick<MemoryKnobsDraft, 'retrievalBudgets'>
}): ReactElement | null {
  const providers = appSettingsStore.useAppSettings((s) => s.providers)
  const profiles = appSettingsStore.useAppSettings((s) => s.profiles)
  const assignments = appSettingsStore.useAppSettings((s) => s.assignments)
  const window = headroomWindowOf(modelConfigOf({ providers, profiles, assignments }, undefined))
  const state = budgetsSummaryState(draft, window)
  if (state === null) return null
  const { total } = state
  return (
    <View testID="story-defaults-budgets" className="gap-2">
      <Text size="sm" className="font-medium">
        {state.kind === 'total'
          ? t('storySettings:memory.headroom.total', { total })
          : t('settings:storyDefaults.budgets.ofWindow', { total, window: state.window })}
      </Text>
      {state.kind === 'over' ? (
        <View className="gap-1">
          {/* Around the tag alone: a text sized to its content is as wide as its longest word. */}
          <View className="items-start">
            <Tag tone="warning">{t('storySettings:memory.headroom.overTag')}</Tag>
          </View>
          <Text size="xs" variant="muted">
            {t('storySettings:memory.headroom.budgetsOver', { window: state.window })}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
