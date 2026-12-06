import {
  computeSessionSnapshot,
  type SaveSessionSnapshot as CoreSaveSessionSnapshot,
  type SectionDirtyState as CoreSectionDirtyState,
} from '@/components/settings/save-session-snapshot'

import { storySettingsTabOrder, type StorySettingsTabId } from './tabs'

export {
  cloneDraft,
  removeSection,
  sameDraft,
  upsertSection,
} from '@/components/settings/save-session-snapshot'
export type { FlaggedField } from '@/components/settings/save-session-snapshot'

export type SectionDirtyState = CoreSectionDirtyState<StorySettingsTabId>
export type SaveSessionSnapshot = CoreSaveSessionSnapshot<StorySettingsTabId>

/** Returns a fresh snapshot per dirty call — derive it (useMemo), never store it in state. */
export function computeSnapshot(sections: readonly SectionDirtyState[]): SaveSessionSnapshot {
  return computeSessionSnapshot(sections, storySettingsTabOrder)
}
