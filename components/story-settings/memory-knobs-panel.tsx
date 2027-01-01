import { useMemo, type ReactNode } from 'react'
import { View } from 'react-native'

import type { StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'

import {
  ChapterCloseSection,
  ClassifierCadenceSection,
  KeywordRetrievalSection,
  PromptContextSection,
  RetrievalBudgetsSection,
} from './memory-knob-sections'
import {
  MEMORY_KNOBS_KEYS,
  memoryKnobsDirtyKeys,
  toMemoryKnobsDraft,
  toMemoryKnobsPatch,
  validateMemoryKnobs,
  type MemoryKnobsDraft,
} from './memory-knobs'
import { useStorySettingsSection } from './save-session'
import { pickKeys, useHeldEdits } from './use-held-edits'

type MemoryKnobsPanelProps = {
  settings: StorySettings
  disabled?: boolean
  disabledReason?: string
  /** Rendered between Classifier and Retrieval budgets, where canon places the Embedder section. */
  embedder?: ReactNode
  /** The plain total's stand-in for the live draft; `null` shows no line, `undefined` the total. */
  budgetsSummary?: (draft: MemoryKnobsDraft) => Exclude<ReactNode, undefined>
  /** The Classifier section's piggyback record, under its toggle. */
  recordSlot?: ReactNode
  /** The Classifier section's status block, at its end. */
  statusSlot?: ReactNode
}

/**
 * ONE section over one draft: Classifier's overlap indicator and Prompt context's full-chapter
 * hint read other groups' unsaved values. No slot is a section of the session, though a press in
 * one may ask through its `requestLeave`.
 */
export function MemoryKnobsPanel({
  settings,
  disabled = false,
  disabledReason,
  embedder,
  budgetsSummary,
  recordSlot,
  statusSlot,
}: MemoryKnobsPanelProps) {
  const stored = useMemo(() => toMemoryKnobsDraft(settings), [settings])
  const { draft, edits, edit, reset } = useHeldEdits(stored)
  const dirtyKeys = memoryKnobsDirtyKeys(draft, settings)
  const problem = validateMemoryKnobs(draft)

  useStorySettingsSection({
    id: 'memory-knobs',
    tab: 'memory',
    dirtyFields: dirtyKeys.map((key) => t(`storySettings:memory.knobs.field.${key}`)),
    invalidReason: problem != null ? t(`storySettings:memory.knobs.invalid.${problem}`) : undefined,
    // The knobs held, never a diff vs `settings`: it is re-read after the store refresh.
    getPatch: () =>
      pickKeys(
        toMemoryKnobsPatch(draft),
        MEMORY_KNOBS_KEYS.filter((key) => key in edits),
      ),
    reset,
  })

  const sectionProps = {
    draft,
    // Derived from the live prop, so a revert after a save lands on the saved value.
    baseline: stored,
    onChange: (next: MemoryKnobsDraft) =>
      edit(() => pickKeys(next, memoryKnobsDirtyKeys(next, draft))),
    problem,
    disabled,
    disabledReason,
  }
  return (
    <View testID="memory-knobs-panel" className="gap-6">
      <ChapterCloseSection {...sectionProps} />
      <PromptContextSection {...sectionProps} />
      <ClassifierCadenceSection {...sectionProps} recordSlot={recordSlot} statusSlot={statusSlot} />
      {embedder}
      <RetrievalBudgetsSection {...sectionProps} summarySlot={budgetsSummary?.(draft)} />
      <KeywordRetrievalSection {...sectionProps} />
    </View>
  )
}

export type { MemoryKnobsPanelProps }
