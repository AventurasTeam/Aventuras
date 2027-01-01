import { describe, expect, it } from 'vitest'

import type { ClassifierStatus } from '@/lib/db'
import type { ClassifierPanelRead } from '@/lib/pipeline'

import {
  classifierPanelState,
  failedReasonText,
  runNowState,
  type RunNowInput,
} from './classifier-panel'

const IDLE: ClassifierStatus = {
  state: 'idle',
  lastSuccessAt: 1_000,
  lastError: null,
  processedThrough: 47,
}
const FAILED: ClassifierStatus = { ...IDLE, state: 'failed', lastError: 'Rate limit exceeded.' }
const RUNNING: ClassifierStatus = { ...IDLE, state: 'running' }

const readOf = (
  status: ClassifierStatus,
  over: Partial<Omit<ClassifierPanelRead, 'status'>> = {},
): ClassifierPanelRead => ({ status, waiting: 0, work: null, ...over })

const QUIET = { passLive: false, readFailed: false }

describe('classifierPanelState', () => {
  it.each([
    ['no read yet', null],
    ['an idle status', readOf(IDLE)],
    ['a failed status', readOf(FAILED, { work: 'pass' })],
    ['a held branch', readOf(RUNNING, { work: 'held' })],
  ])('reads running while a pass is live, over %s', (_name, read) => {
    expect(classifierPanelState(read, { passLive: true, readFailed: false })).toEqual({
      kind: 'running',
    })
  })

  it('reads running while a pass is live, over a failed read', () => {
    expect(classifierPanelState(null, { passLive: true, readFailed: true })).toEqual({
      kind: 'running',
    })
  })

  it('reads unreadable once the last read failed, whatever an earlier one brought', () => {
    const live = { passLive: false, readFailed: true }
    expect(classifierPanelState(null, live)).toEqual({ kind: 'unreadable' })
    expect(classifierPanelState(readOf(IDLE), live)).toEqual({ kind: 'unreadable' })
  })

  it('reads loading before any read', () => {
    expect(classifierPanelState(null, QUIET)).toEqual({ kind: 'loading' })
  })

  it('reads held for a branch a pass left running', () => {
    expect(classifierPanelState(readOf(RUNNING, { work: 'held' }), QUIET)).toEqual({ kind: 'held' })
  })

  // The read caught a pass that has ended since; the settle's own read replaces it.
  it('reads running for a running status on a branch that is not held', () => {
    expect(classifierPanelState(readOf(RUNNING), QUIET)).toEqual({ kind: 'running' })
  })

  it.each([
    { work: 'pass' as const, owed: true },
    { work: 'close' as const, owed: false },
    { work: null, owed: false },
  ])('reads failed with the bare error, owed $owed under work $work', ({ work, owed }) => {
    expect(classifierPanelState(readOf(FAILED, { waiting: 4, work }), QUIET)).toEqual({
      kind: 'failed',
      reason: 'Rate limit exceeded.',
      owed,
    })
  })

  it('reads failed with no reason when none is stored', () => {
    const status: ClassifierStatus = { ...FAILED, lastError: null }
    expect(classifierPanelState(readOf(status), QUIET)).toEqual({
      kind: 'failed',
      reason: null,
      owed: false,
    })
  })

  it('reads idle with the time, the watermark and the waiting count', () => {
    expect(classifierPanelState(readOf(IDLE, { waiting: 3 }), QUIET)).toEqual({
      kind: 'idle',
      lastRunAt: 1_000,
      readThrough: 47,
      waiting: 3,
    })
  })

  // An edit of the opening, at position 1, clamps the watermark to 0.
  it('reads a watermark of 0 as none: no entry has that number', () => {
    const clamped = readOf({ ...IDLE, processedThrough: 0 }, { waiting: 1 })
    expect(classifierPanelState(clamped, QUIET)).toEqual({
      kind: 'idle',
      lastRunAt: 1_000,
      readThrough: null,
      waiting: 1,
    })
  })

  it('reads idle with each part null or 0 on a branch no pass has read', () => {
    const status: ClassifierStatus = { ...IDLE, lastSuccessAt: null, processedThrough: null }
    expect(classifierPanelState(readOf(status), QUIET)).toEqual({
      kind: 'idle',
      lastRunAt: null,
      readThrough: null,
      waiting: 0,
    })
  })
})

const GATE = 'Updating memory. Cancel to edit.'
const HELD = 'This branch is held until you restart the app.'
const NOT_OPEN =
  "This story isn't open on this branch. Open it in the reader to run the classifier."

const input = (over: Partial<RunNowInput> = {}): RunNowInput => ({
  panel: 'idle',
  openOnBranch: true,
  editBlocked: false,
  gateReason: undefined,
  starting: false,
  ...over,
})

const RUNNABLE = ['idle', 'failed', 'unreadable'] as const

describe('runNowState', () => {
  it.each(RUNNABLE)('is enabled over %s', (panel) => {
    expect(runNowState(input({ panel }))).toEqual({ disabled: false, reason: undefined })
  })

  it.each(['loading', 'running'] as const)(
    'is disabled with no reason over %s, on an open branch or not',
    (panel) => {
      const disabled = { disabled: true, reason: undefined }
      expect(runNowState(input({ panel }))).toEqual(disabled)
      expect(runNowState(input({ panel, openOnBranch: false }))).toEqual(disabled)
    },
  )

  it('is disabled with the held reason, on an open branch or not', () => {
    const held = { disabled: true, reason: HELD }
    expect(runNowState(input({ panel: 'held' }))).toEqual(held)
    expect(runNowState(input({ panel: 'held', openOnBranch: false }))).toEqual(held)
  })

  it.each(RUNNABLE)(
    "is disabled with the not-open reason over %s when the story isn't open on the branch",
    (panel) => {
      expect(runNowState(input({ panel, openOnBranch: false }))).toEqual({
        disabled: true,
        reason: NOT_OPEN,
      })
    },
  )

  it('is disabled with no reason between the press and the end of its run', () => {
    const disabled = { disabled: true, reason: undefined }
    expect(runNowState(input({ starting: true }))).toEqual(disabled)
    expect(runNowState(input({ starting: true, panel: 'held' }))).toEqual(disabled)
  })

  it("is disabled with the gate's reason first, whatever else holds", () => {
    const gated = { disabled: true, reason: GATE }
    const blocked = { editBlocked: true, gateReason: GATE }
    expect(runNowState(input(blocked))).toEqual(gated)
    expect(runNowState(input({ ...blocked, starting: true }))).toEqual(gated)
    expect(runNowState(input({ ...blocked, panel: 'running' }))).toEqual(gated)
    expect(runNowState(input({ ...blocked, panel: 'held', openOnBranch: false }))).toEqual(gated)
  })
})

describe('failedReasonText', () => {
  it.each([
    ['no-profile-assigned', 'the classifier agent has no profile assigned'],
    ['profile-missing', "the classifier agent's assigned profile is missing"],
    ['no-model-selected', "the classifier agent's profile has no model selected"],
    ['provider-missing', "the classifier model's provider is missing"],
    [
      'override-provider-missing',
      "this story's classifier model override names a provider that no longer exists",
    ],
  ])('words the resolver code %s', (code, text) => {
    expect(failedReasonText(code)).toBe(text)
  })

  it('gives any other error as it is stored', () => {
    expect(failedReasonText('timeout after 300000ms')).toBe('timeout after 300000ms')
    expect(failedReasonText('no-model-selected for classifier')).toBe(
      'no-model-selected for classifier',
    )
  })

  it('puts an error of several lines on one', () => {
    expect(failedReasonText('JSON parsing failed:\n  Unexpected token }\n\n  at line 3')).toBe(
      'JSON parsing failed: Unexpected token } at line 3',
    )
  })

  // The sentence around it ends with its own.
  it.each([
    ['Rate limit exceeded.', 'Rate limit exceeded'],
    ['Rate limit exceeded...', 'Rate limit exceeded'],
    ['Rate limit exceeded.\n', 'Rate limit exceeded'],
    ['The model v1.5 is gone.', 'The model v1.5 is gone'],
  ])('drops the closing full stops of %j', (stored, text) => {
    expect(failedReasonText(stored)).toBe(text)
  })

  it.each(['', '  \n ', '...', ' . . '])('gives none for %j', (stored) => {
    expect(failedReasonText(stored)).toBeNull()
  })
})
