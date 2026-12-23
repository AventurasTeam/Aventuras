import { describe, expect, it } from 'vitest'

import type { PipelineError } from '../types'
import { outcomeReasonOf } from './outcome-reason'

const CONTEXT_WINDOW: PipelineError = {
  kind: 'context-window',
  target: 'narrative',
  detectedBy: 'check',
  estimate: 71_234,
  window: 65_536,
  windowSource: 'configured',
  providerId: 'prov-1',
  modelId: 'model-1',
}

const REPLY_CUT_OFF: PipelineError = {
  kind: 'reply-cut-off',
  target: 'classifier',
  cause: 'max-output',
  outputTokens: 512,
  reasoningTokens: 300,
  maxOutput: 512,
  window: null,
  providerId: 'prov-1',
  modelId: 'model-1',
  fromOverride: false,
}

const CASES: [string, PipelineError, string][] = [
  [
    'a provider timeout',
    { kind: 'provider', reason: 'timeout', detail: 'classifier: timeout after 30000ms' },
    'timeout',
  ],
  ['a provider auth failure', { kind: 'provider', reason: 'auth', detail: 'HTTP 401' }, 'auth'],
  [
    'an embedder init failure',
    { kind: 'embedder', reason: 'init', detail: 'model files missing', staleCount: null },
    'init',
  ],
  ['a context-window failure', CONTEXT_WINDOW, 'context-window'],
  ['a cut-off reply', REPLY_CUT_OFF, 'reply-cut-off'],
  [
    'a resolver failure',
    {
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'classifier',
      phaseName: 'classify',
    },
    'no-profile-assigned',
  ],
  [
    'a model flagged off for tool calling',
    {
      kind: 'config-resolver',
      failure: 'tool-calling-off',
      modelId: 'model-1',
      target: 'lore-mgmt',
      phaseName: 'agent',
    },
    'tool-calling-off',
  ],
  ['a phase-logic failure', { kind: 'phase-logic', detail: 'model refused' }, 'model refused'],
  ['an action-layer failure', { kind: 'action-layer', detail: 'disk I/O error' }, 'disk I/O error'],
  [
    'an orchestrator failure',
    { kind: 'orchestrator', detail: 'reverse-replay failed: locked' },
    'reverse-replay failed: locked',
  ],
]

const EMPTY_DETAIL: [string, PipelineError][] = [
  ['phase-logic', { kind: 'phase-logic', detail: '' }],
  ['action-layer', { kind: 'action-layer', detail: '' }],
  ['orchestrator', { kind: 'orchestrator', detail: '' }],
]

describe('outcomeReasonOf', () => {
  it('names a run that ended with no failure user-cancel', () => {
    expect(outcomeReasonOf(undefined)).toBe('user-cancel')
  })

  it.each(CASES)('names %s', (_label, failure, reason) => {
    expect(outcomeReasonOf(failure)).toBe(reason)
  })

  it.each(EMPTY_DETAIL)('names an empty-detail %s failure by its kind', (kind, failure) => {
    expect(outcomeReasonOf(failure)).toBe(kind)
  })
})
