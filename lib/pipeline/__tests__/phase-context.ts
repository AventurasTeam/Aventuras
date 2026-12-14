import type { DbCtx } from '@/lib/db'
import { makeLogger } from '@/lib/diagnostics'

import { runPreflightSnapshot } from '../runtime/preflight'
import type { PhaseContext } from '../types'

export type PhaseContextOverrides = Partial<PhaseContext> &
  DbCtx &
  Pick<PhaseContext, 'storyId' | 'branchId'>

/**
 * A whole context for a phase a test drives itself. Each field is picked by name, so extra keys a
 * fixture spreads into `overrides` stay out; `runSettings` defaults to the snapshot pre-flight
 * would take now.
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
    runSettings: overrides.runSettings ?? runPreflightSnapshot(storyId, branchId),
  }
}
