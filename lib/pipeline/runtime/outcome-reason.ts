import { pipelineErrorDetail } from '../call-error'
import type { PipelineError } from '../types'

/** The concise reason a run's capture ends with; a run that ends with no failure was cancelled. */
export function outcomeReasonOf(failure: PipelineError | undefined): string {
  if (failure === undefined) return 'user-cancel'
  switch (failure.kind) {
    case 'provider':
    case 'embedder':
      return failure.reason
    case 'context-window':
    case 'reply-cut-off':
      return failure.kind
    case 'config-resolver':
      return failure.failure
    case 'phase-logic':
    case 'action-layer':
    case 'orchestrator':
      // `||`, not `??`: pipelineErrorDetail always returns a string, and an empty one names nothing.
      return pipelineErrorDetail(failure) || failure.kind
    default: {
      const _exhaustive: never = failure
      return _exhaustive
    }
  }
}
