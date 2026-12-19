import {
  describeCallRetryError,
  describeContextWindow,
  describeReplyCutOff,
  type CallRetryError,
  type GenerateStructuredResult,
  type ResolveTarget,
} from '@/lib/ai'

import type { ConfigResolverError, PhaseEmittedEvent, PipelineError } from './types'

// CallRetryError is lib/ai's vocabulary; the pipeline maps it to PipelineError
// when it surfaces recoverable_error / fatal events (generation-pipeline.md →
// Two retry tiers). lib/ai stays free of an upward PipelineError dependency.
export function toPipelineError(e: CallRetryError, target: ResolveTarget): PipelineError {
  switch (e.tier) {
    case 'provider': {
      const error = {
        kind: 'provider' as const,
        reason: e.reason,
        ...(e.detail !== undefined ? { detail: e.detail } : {}),
        ...(e.fromOverride !== undefined ? { fromOverride: e.fromOverride } : {}),
      }
      // Only a hinted entry offers a fix, so the slot rides with the hint alone.
      return e.possibleCapabilityMismatch === undefined
        ? error
        : { ...error, possibleCapabilityMismatch: e.possibleCapabilityMismatch, target }
    }
    case 'parse':
      return { kind: 'phase-logic', detail: e.detail }
    case 'context-window': {
      const { tier: _tier, ...failure } = e
      return { kind: 'context-window', target, ...failure }
    }
    case 'reply-cut-off': {
      const { tier: _tier, ...failure } = e
      return { kind: 'reply-cut-off', target, ...failure }
    }
  }
}

export type StructuredCallFailure = Exclude<
  GenerateStructuredResult<unknown>,
  { status: 'ok' } | { status: 'aborted' }
>

// classifier.md → Status block: a provider timeout's detail opens on its target
// (providerTimeoutDetail), which the status block leaves out.
function bareCause(error: CallRetryError, target: ResolveTarget): string {
  const described = describeCallRetryError(error)
  const prefix = `${target}: `
  return error.tier === 'provider' && error.reason === 'timeout' && described.startsWith(prefix)
    ? described.slice(prefix.length)
    : described
}

/**
 * A structured call that failed, as the run's error. `lastError` keeps the bare cause for a status
 * block; the error, which the reader shows, keeps the target's prefix.
 */
export function structuredCallFailure(
  result: StructuredCallFailure,
  call: { target: ResolveTarget; phaseName: string },
): { lastError: string; error: PipelineError } {
  switch (result.status) {
    // A config fault, so the reader's entry can offer its fix.
    case 'not-configured':
      return {
        lastError: result.kind,
        error: {
          kind: 'config-resolver',
          failure: result.kind,
          target: call.target,
          phaseName: call.phaseName,
        },
      }
    case 'failed':
      return {
        lastError: bareCause(result.error, call.target),
        error: toPipelineError(result.error, call.target),
      }
  }
}

/** generation-pipeline.md → Two retry tiers: one event per retried attempt, however the call ended. */
export function* retriedAttemptEvents(
  result: { recoverable: readonly CallRetryError[] } | { status: 'not-configured' },
  target: ResolveTarget,
): Generator<PhaseEmittedEvent, void> {
  if (!('recoverable' in result)) return
  for (const attempt of result.recoverable)
    yield { type: 'recoverable_error', error: toPipelineError(attempt, target) }
}

function describeConfigResolver(e: ConfigResolverError): string {
  const model = e.failure === 'tool-calling-off' ? `; model ${e.modelId}` : ''
  return `${e.failure} for ${e.target} in phase ${e.phaseName}${model}`
}

/** Log and status detail: the arm's own (may span lines), or the window, cut-off or resolver failure described. */
export function pipelineErrorDetail(e: PipelineError): string | undefined {
  switch (e.kind) {
    case 'context-window':
      return describeContextWindow(e)
    case 'reply-cut-off':
      return describeReplyCutOff(e)
    case 'config-resolver':
      return describeConfigResolver(e)
    case 'provider':
    case 'phase-logic':
    case 'action-layer':
    case 'orchestrator':
    case 'embedder':
      return e.detail
    default: {
      const _exhaustive: never = e
      return _exhaustive
    }
  }
}
