import { db, type StorySettings } from '@/lib/db'
import { passLiveIn, readClassifierPanel } from '@/lib/pipeline'
import { generationStore } from '@/lib/stores'

import { classifierPanelState, type ClassifierPanelState } from './classifier-panel'
import { useBranchRead } from './use-branch-read'

type ClassifierPanelInput = {
  branchId: string
  /** The stored settings, never a draft. */
  settings: StorySettings
  active: boolean
}

/** What the Classifier section's status block shows, for a branch whose story may not be open. */
export function useClassifierPanel({
  branchId,
  settings,
  active,
}: ClassifierPanelInput): ClassifierPanelState {
  const { data, failed } = useBranchRead({
    name: 'classifier-panel',
    branchId,
    // The settings `readClassifierPanel`'s answer turns on: the cadence, and a close's.
    deps: [settings.classifierCadence, settings.chapterAutoClose, settings.chapterTokenThreshold],
    active,
    read: () => readClassifierPanel({ branchId, settings }, { db }),
    failureKind: 'app.classifier_panel_read_failed',
  })
  const passLive = generationStore.useGeneration((s) => passLiveIn(s.txState, branchId))
  return classifierPanelState(data, { passLive, readFailed: failed })
}
