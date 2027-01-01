import { useState } from 'react'

import { db, type StorySettings } from '@/lib/db'
import { passLiveIn, readClassifierPanel, type OwedWorkSettings } from '@/lib/pipeline'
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
  // Dropped with no run to settle when its close fails its pre-flight.
  const closePicked = generationStore.useGeneration((s) => s.txState.pendingClose.has(branchId))
  const { classifierCadence, chapterAutoClose, chapterTokenThreshold } = settings
  const owedOn: OwedWorkSettings = { classifierCadence, chapterAutoClose, chapterTokenThreshold }
  const { data, failed, current } = useBranchRead({
    name: 'classifier-panel',
    branchId,
    // What `readClassifierPanel`'s answer turns on that moves with no settle.
    deps: [...Object.values(owedOn), closePicked],
    active,
    read: () => readClassifierPanel({ branchId, settings }, { db }),
  })
  const passLive = generationStore.useGeneration((s) => passLiveIn(s.txState, branchId))
  // The store update that ends a pass moves the read's key, so until that key's read settles, the
  // one in hand may predate the pass and say nothing of how it went.
  const [unreadPass, setUnreadPass] = useState<string | null>(null)
  const passUnread = passLive || (unreadPass === branchId && !current)
  const owed = passUnread ? branchId : null
  if (owed !== unreadPass) setUnreadPass(owed)
  return classifierPanelState(data, { passLive: passUnread, readFailed: failed })
}
