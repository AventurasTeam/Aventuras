import { useMemo, type ReactElement } from 'react'
import { View } from 'react-native'

import { EmbedderDefaultCard } from '@/components/compounds/embedder-default-card'
import { pickKeys } from '@/components/settings/use-held-edits'
import {
  ChapterCloseSection,
  ClassifierCadenceSection,
  KeywordRetrievalSection,
  PromptContextSection,
  RetrievalBudgetsSection,
} from '@/components/story-settings/memory-knob-sections'
import {
  memoryKnobsDirtyKeys,
  validateMemoryKnobs,
  type MemoryKnobsDraft,
} from '@/components/story-settings/memory-knobs'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

import { LoreCreateCapRow } from './lore-create-cap-row'
import { useAppSettingsSection } from './save-session'
import { StoryDefaultsBudgetsSummary } from './story-defaults-budgets-summary'
import { memoryDefaultsOf, memoryDefaultsOps } from './story-defaults-draft'
import type { AppSettingsRailTabId } from './tabs'
import { useHeldEdits } from './use-held-edits'

export type StoryDefaultsMemoryPanelProps = {
  /** The guarded tab switch: the card's `Manage` is a tab change like the rail's. */
  requestTab: (id: AppSettingsRailTabId) => void
}

/** Story Defaults · Memory: a story's five knob sections, the default embedder, the limits. */
export function StoryDefaultsMemoryPanel({
  requestTab,
}: StoryDefaultsMemoryPanelProps): ReactElement {
  const defaults = appSettingsStore.useAppSettings((s) => s.defaultStorySettings)
  const storedCap = appSettingsStore.useAppSettings((s) => s.closeLoreCreateCap)
  const stored = useMemo(() => memoryDefaultsOf(defaults), [defaults])
  const storedLimits = useMemo(() => ({ loreCreateCap: storedCap }), [storedCap])
  const knobs = useHeldEdits(stored)
  const limits = useHeldEdits(storedLimits)
  const { draft } = knobs
  const { loreCreateCap } = limits.draft
  const problem = validateMemoryKnobs(draft)

  useAppSettingsSection({
    id: 'story-defaults-memory',
    tab: 'memory',
    rank: 0,
    dirtyFields: memoryKnobsDirtyKeys(draft, stored).map((key) =>
      t(`storySettings:memory.knobs.field.${key}`),
    ),
    invalidReason: problem != null ? t(`storySettings:memory.knobs.invalid.${problem}`) : undefined,
    getOps: () => memoryDefaultsOps(draft, stored),
    getDraftSnapshot: () => knobs.edits,
    reset: knobs.reset,
  })
  useAppSettingsSection({
    id: 'story-defaults-lore-cap',
    tab: 'memory',
    rank: 1,
    dirtyFields: loreCreateCap === storedCap ? [] : [t('settings:storyDefaults.limits.field')],
    getOps: () => [{ kind: 'set-lore-create-cap', value: loreCreateCap }],
    getDraftSnapshot: () => limits.edits,
    reset: limits.reset,
  })

  const sectionProps = {
    draft,
    baseline: stored,
    onChange: (next: MemoryKnobsDraft) =>
      knobs.edit(() => pickKeys(next, memoryKnobsDirtyKeys(next, draft))),
    problem,
    // app-settings.md → During a run: no control here waits for one.
    disabled: false,
  }
  return (
    <View testID="story-defaults-memory" className="gap-6">
      <Text size="sm" variant="muted">
        {t('settings:storyDefaults.intro')}
      </Text>
      <ChapterCloseSection {...sectionProps} />
      <PromptContextSection {...sectionProps} />
      <ClassifierCadenceSection {...sectionProps} />
      <RetrievalBudgetsSection
        {...sectionProps}
        summarySlot={<StoryDefaultsBudgetsSummary draft={draft} />}
      />
      <KeywordRetrievalSection {...sectionProps} />
      <EmbedderDefaultCard onManage={() => requestTab('embedding-models')} />
      <View className="border-t border-border pt-6">
        <LoreCreateCapRow
          value={loreCreateCap}
          onChange={(next) => limits.edit(() => ({ loreCreateCap: next }))}
        />
      </View>
    </View>
  )
}
