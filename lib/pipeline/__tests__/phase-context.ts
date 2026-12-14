import type { DbCtx } from '@/lib/db'
import { makeLogger } from '@/lib/diagnostics'
import { currentStoryStore } from '@/lib/stores'

import { preflightSnapshot } from '../runtime/preflight'
import type { PhaseContext, PreflightSnapshot } from '../types'

export type PhaseContextOverrides = Partial<PhaseContext> &
  DbCtx &
  Pick<PhaseContext, 'storyId' | 'branchId'>

/**
 * A whole context for a phase a test drives itself. Each field is picked on its own, so a fixture
 * spread into `overrides` adds nothing; `runSettings` defaults to the snapshot pre-flight would
 * take now.
 */
export function phaseContextFor(overrides: PhaseContextOverrides): PhaseContext {
  const { storyId, branchId } = overrides
  const actionId = overrides.actionId ?? 'act_phase_test'
  return {
    actionId,
    abortSignal: overrides.abortSignal ?? new AbortController().signal,
    intermediates: overrides.intermediates ?? {},
    ...('inputs' in overrides ? { inputs: overrides.inputs } : {}),
    log: overrides.log ?? makeLogger(actionId),
    db: overrides.db,
    runInTransaction: overrides.runInTransaction,
    storyId,
    branchId,
    runSettings: overrides.runSettings ?? snapshotFor(storyId, branchId),
  }
}

// As driveRun takes it: the open story's settings only when it is this context's story.
function snapshotFor(storyId: string | null, branchId: string): PreflightSnapshot {
  const open = currentStoryStore.getCurrentStory()
  const ownStory = open?.storyId === storyId && open.branchId === branchId
  return preflightSnapshot(ownStory ? open.settings : undefined)
}
