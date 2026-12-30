import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PipelineAction } from '@/lib/actions/types'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { branches, storyEntries, type StoryEntry } from '@/lib/db'
import {
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  turnCaptureSink,
  type TurnCaptureSummary,
} from '@/lib/diagnostics'
import {
  __resetRegistry,
  CHAPTER_CLOSE_KIND,
  configureDeltaActionPort,
  definePipeline,
  ensureChapterClosePipelineRegistered,
  ensurePerTurnPipelineRegistered,
  ensurePeriodicClassifierPipelineRegistered,
  ensureSuggestionRefreshPipelineRegistered,
  getPipeline,
  PER_TURN_KIND,
  pipelineEventBus,
  runPipeline,
  startPipeline,
  SUGGESTION_REFRESH_KIND,
  type PhaseContext,
  type PhaseEmittedEvent,
  type PhaseFn,
  type PhaseResult,
  type PipelineError,
} from '@/lib/pipeline'
import { generationStore } from '@/lib/stores'

import { expectRan, makeHarness, realDeltaActionPort, resetSingletons } from './harness'
import { captureOf } from './turn-capture'
import { readHeadEntryId } from '../runtime/head-entry'

const base = { affordance: 'invisible', gateBehavior: 'hard-gate', concurrencyPolicy: {} } as const

const GATE_OFF = { isEnabled: () => false, isDebugEnabled: () => false }

function entry(id: string, position: number, kind: StoryEntry['kind'], createdAt = position) {
  return { id, branchId: 'b1', position, kind, content: `entry ${id}`, createdAt }
}

// entryId set: handleEvent records a run's product only from an event that names it.
function createReply(id: string, position: number): PhaseEmittedEvent {
  const action: PipelineAction = {
    kind: 'createStoryEntry',
    source: 'ai_classifier',
    payload: {
      entry: { id, branchId: 'b1', position, kind: 'ai_reply', content: id, createdAt: position },
    },
  }
  return { type: 'delta_emitted', entryId: id, action }
}

async function* noop(): AsyncGenerator<never, PhaseResult> {
  return { status: 'completed' }
}

function createsReply(id: string, position: number): PhaseFn {
  return async function* (): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
    yield createReply(id, position)
    return { status: 'completed' }
  }
}

function recordsSummary(summary: TurnCaptureSummary): PhaseFn {
  return async function* (ctx: PhaseContext): AsyncGenerator<never, PhaseResult> {
    turnCaptureSink.recordSummary(ctx.actionId, summary)
    return { status: 'completed' }
  }
}

describe('run anchors', () => {
  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    resetSingletons()
  })

  it('groups a turn and the two runs it chains under the reply the turn produced', async () => {
    const { ctx } = await makeHarness()
    // An older narrative entry, so a read that missed the reply would anchor elsewhere.
    await ctx.db.insert(storyEntries).values(entry('e_opening', 0, 'opening'))
    const pass: TurnCaptureSummary = { kind: 'periodic-classifier', fromPosition: 0, toPosition: 1 }
    const close: TurnCaptureSummary = {
      kind: 'chapter-close',
      chapterId: 'chap_1',
      sequenceNumber: 1,
    }
    definePipeline({
      kind: 'stand-in-close',
      phases: [{ name: 'close', run: recordsSummary(close) }],
      ...base,
    })
    definePipeline({
      kind: 'stand-in-pass',
      anchorMode: 'head-entry',
      phases: [{ name: 'pass', run: recordsSummary(pass) }],
      chainsTo: () => 'stand-in-close',
      ...base,
    })
    definePipeline({
      kind: 'stand-in-turn',
      anchorMode: 'produced-entry',
      phases: [{ name: 'turn', run: createsReply('e_reply', 1) }],
      chainsTo: () => 'stand-in-pass',
      ...base,
    })

    expect(expectRan(await runPipeline('stand-in-turn', ctx)).outcome).toBe('completed')

    expect(
      getDiagnosticsSnapshot().turnCaptures.map((c) => ({
        kind: c.kind,
        outcome: c.outcome,
        anchorEntryId: c.anchorEntryId,
        targetEntryId: c.targetEntryId,
        summary: c.summary,
      })),
    ).toEqual([
      {
        kind: 'stand-in-turn',
        outcome: 'completed',
        anchorEntryId: 'e_reply',
        targetEntryId: 'e_reply',
        summary: undefined,
      },
      {
        kind: 'stand-in-pass',
        outcome: 'completed',
        anchorEntryId: 'e_reply',
        targetEntryId: undefined,
        summary: pass,
      },
      {
        kind: 'stand-in-close',
        outcome: 'completed',
        anchorEntryId: 'e_reply',
        targetEntryId: undefined,
        summary: close,
      },
    ])
  })

  it('keeps the anchor a head-entry run read when it creates an entry itself', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_head', 1, 'ai_reply'))
    definePipeline({
      kind: 'stand-in-pass',
      phases: [{ name: 'pass', run: createsReply('e_new', 2) }],
      ...base,
    })

    const run = expectRan(await runPipeline('stand-in-pass', ctx))

    expect(run.outcome).toBe('completed')
    // The create landed, so a capture that took it for the run's product would read e_new.
    const ids = (await ctx.db.select({ id: storyEntries.id }).from(storyEntries)).map((r) => r.id)
    expect(ids).toContain('e_new')
    const capture = captureOf(run.actionId)
    expect(capture?.anchorEntryId).toBe('e_head')
    expect(capture).not.toHaveProperty('targetEntryId')
  })
})

describe('the head read', () => {
  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    resetSingletons()
  })

  it('reads the head once for a head-entry run while diagnostics is on', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_head', 1, 'ai_reply'))
    definePipeline({ kind: 'stand-in-pass', phases: [{ name: 'pass', run: noop }], ...base })
    const select = vi.spyOn(ctx.db, 'select')

    const run = expectRan(await runPipeline('stand-in-pass', ctx))

    expect(run.outcome).toBe('completed')
    expect(select).toHaveBeenCalledTimes(1)
    expect(captureOf(run.actionId)?.anchorEntryId).toBe('e_head')
  })

  it('reads nothing while diagnostics is off', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_head', 1, 'ai_reply'))
    definePipeline({ kind: 'stand-in-pass', phases: [{ name: 'pass', run: noop }], ...base })
    configureDiagnosticsGate(GATE_OFF)
    const select = vi.spyOn(ctx.db, 'select')

    const run = expectRan(await runPipeline('stand-in-pass', ctx))

    expect(run.outcome).toBe('completed')
    expect(select).not.toHaveBeenCalled()
  })

  it('reads nothing for a produced-entry run', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_head', 1, 'ai_reply'))
    definePipeline({
      kind: 'stand-in-turn',
      anchorMode: 'produced-entry',
      phases: [{ name: 'turn', run: noop }],
      ...base,
    })
    const select = vi.spyOn(ctx.db, 'select')

    const run = expectRan(await runPipeline('stand-in-turn', ctx))

    expect(run.outcome).toBe('completed')
    expect(select).not.toHaveBeenCalled()
    expect(captureOf(run.actionId)).not.toHaveProperty('anchorEntryId')
  })

  it('fails open when the read throws: no anchor, a completed run and a debug line', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_head', 1, 'ai_reply'))
    definePipeline({ kind: 'stand-in-pass', phases: [{ name: 'pass', run: noop }], ...base })
    vi.spyOn(ctx.db, 'select').mockImplementationOnce(() => {
      throw new Error('head read failed')
    })
    // A step a read, so two stamps in one millisecond can't hide which came first.
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now++)

    const run = expectRan(await runPipeline('stand-in-pass', ctx))

    expect(run.outcome).toBe('completed')
    const capture = captureOf(run.actionId)
    expect(capture).toMatchObject({ outcome: 'completed' })
    expect(capture).not.toHaveProperty('anchorEntryId')
    const lines = getDiagnosticsSnapshot().logEntries.filter(
      (e) => e.kind === 'pipeline.anchor_read_failed',
    )
    // Inside the run's span: the inspector tells a run that may have lost lines by its start.
    expect(lines[0]?.emittedAt).toBeGreaterThan(capture!.startedAt)
    expect(lines).toEqual([
      expect.objectContaining({
        level: 'debug',
        actionId: run.actionId,
        fields: { runId: run.runId, kind: 'stand-in-pass', error: 'head read failed' },
      }),
    ])
  })

  it('leaves the anchor unset on a branch with no narrative entry', async () => {
    const { ctx } = await makeHarness()
    await ctx.db
      .insert(storyEntries)
      .values([entry('e_action', 1, 'user_action'), entry('s_tail', 2, 'system')])
    definePipeline({ kind: 'stand-in-pass', phases: [{ name: 'pass', run: noop }], ...base })

    const run = expectRan(await runPipeline('stand-in-pass', ctx))

    expect(run.outcome).toBe('completed')
    const capture = captureOf(run.actionId)
    expect(capture).toMatchObject({ outcome: 'completed' })
    expect(capture).not.toHaveProperty('anchorEntryId')
  })
})

describe('readHeadEntryId', () => {
  it("takes the branch's newest reply, past a later user_action, a system row and another branch", async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(branches).values({ id: 'b2', storyId: 's1', name: 'fork', createdAt: 1 })
    await ctx.db
      .insert(storyEntries)
      .values([
        entry('e_opening', 1, 'opening'),
        entry('e_reply', 2, 'ai_reply'),
        entry('e_action', 3, 'user_action'),
        entry('s_tail', 4, 'system'),
        { ...entry('x_reply', 9, 'ai_reply'), branchId: 'b2' },
      ])

    expect(await readHeadEntryId(ctx.db, 'b1')).toBe('e_reply')
  })

  it('takes the opening on a branch with no reply yet', async () => {
    const { ctx } = await makeHarness()
    await ctx.db
      .insert(storyEntries)
      .values([entry('e_opening', 1, 'opening'), entry('e_action', 2, 'user_action')])

    expect(await readHeadEntryId(ctx.db, 'b1')).toBe('e_opening')
  })

  it('ranks position above createdAt', async () => {
    const { ctx } = await makeHarness()
    await ctx.db
      .insert(storyEntries)
      .values([entry('e_head', 2, 'ai_reply', 1), entry('e_older', 1, 'ai_reply', 9)])

    expect(await readHeadEntryId(ctx.db, 'b1')).toBe('e_head')
  })

  // The later row goes in first: a backward index scan alone would return the other one.
  it('breaks a tie on position by the later createdAt', async () => {
    const { ctx } = await makeHarness()
    await ctx.db.insert(storyEntries).values(entry('e_late', 2, 'ai_reply', 5))
    await ctx.db.insert(storyEntries).values(entry('e_early', 2, 'ai_reply', 1))

    expect(await readHeadEntryId(ctx.db, 'b1')).toBe('e_late')
  })

  it('is undefined for a branch with no narrative entry', async () => {
    const { ctx } = await makeHarness()
    await ctx.db
      .insert(storyEntries)
      .values([entry('e_action', 1, 'user_action'), entry('s_tail', 2, 'system')])

    expect(await readHeadEntryId(ctx.db, 'b1')).toBeUndefined()
  })
})

describe("the shipped pipelines' anchor modes", () => {
  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    resetSingletons()
  })

  it('declares produced-entry on per-turn alone; every other pipeline reads the head', () => {
    ensurePerTurnPipelineRegistered()
    ensurePeriodicClassifierPipelineRegistered()
    ensureChapterClosePipelineRegistered()
    ensureSuggestionRefreshPipelineRegistered()

    expect(getPipeline(PER_TURN_KIND).anchorMode).toBe('produced-entry')
    for (const kind of [PERIODIC_CLASSIFIER_KIND, CHAPTER_CLOSE_KIND, SUGGESTION_REFRESH_KIND])
      expect(getPipeline(kind).anchorMode, kind).toBeUndefined()
  })
})

describe('phase durations and outcome reasons', () => {
  async function* stopsWhenCancelled(
    ctx: PhaseContext,
  ): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
    return ctx.abortSignal.aborted ? { status: 'aborted' } : { status: 'completed' }
  }

  function failsWith(error: PipelineError): () => AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
    return async function* (): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
      return { status: 'failed', error }
    }
  }

  const cancelAtPhaseStart = () =>
    pipelineEventBus.subscribe('phase_start', (e) => {
      generationStore.getTxState().runs.get(e.runId)?.abortController.abort()
    })

  // Under the real clock a stub phase takes 0 ms, so a constant-0 duration would pass.
  const tickClock = () => {
    let now = 1_000
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 5))
    return { advance: (ms: number) => (now += ms) }
  }

  const refuseReversals = () =>
    configureDeltaActionPort({
      ...realDeltaActionPort(),
      reverseRunGroup: () => Promise.reject(new Error('reverse failed')),
    })

  const runAbortedFields = () =>
    getDiagnosticsSnapshot().logEntries.find((e) => e.kind === 'pipeline.run_aborted')?.fields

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

  const FAILURES: [string, PipelineError, string][] = [
    [
      'a provider timeout',
      { kind: 'provider', reason: 'timeout', detail: 'classifier: timeout after 30000ms' },
      'timeout',
    ],
    ['a context-window failure', CONTEXT_WINDOW, 'context-window'],
    ['a phase-logic failure', { kind: 'phase-logic', detail: 'model refused' }, 'model refused'],
  ]

  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    resetSingletons()
  })

  it("sets each exit's durationMs to its at minus its enter's, a parallel group being one node", async () => {
    const { ctx } = await makeHarness()
    const clock = tickClock()
    async function* takes100(): AsyncGenerator<PhaseEmittedEvent, PhaseResult> {
      // Suspends first, so an exit read after the phase starts but before it is awaited misses the 100.
      await Promise.resolve()
      clock.advance(100)
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'timed',
      phases: [
        { name: 'first', run: takes100 },
        {
          name: 'group',
          parallel: [
            { name: 'left', run: noop },
            { name: 'right', run: takes100 },
          ],
        },
        { name: 'last', run: noop },
      ],
      ...base,
    })

    const result = expectRan(await runPipeline('timed', ctx))

    const events = captureOf(result.actionId)?.phaseEvents ?? []
    expect(events.map((e) => [e.phase, e.kind])).toEqual([
      ['first', 'enter'],
      ['first', 'exit'],
      ['group', 'enter'],
      ['group', 'exit'],
      ['last', 'enter'],
      ['last', 'exit'],
    ])
    for (const exit of events.filter((e) => e.kind === 'exit')) {
      const enter = events.find((e) => e.kind === 'enter' && e.phase === exit.phase)
      expect(exit.durationMs).toBe(exit.at - enter!.at)
    }
    const durationOf = (phase: string) =>
      events.find((e) => e.kind === 'exit' && e.phase === phase)?.durationMs
    // The 100 the node's own run advances the clock, plus the exit read's tick.
    expect(durationOf('first')).toBe(105)
    expect(durationOf('group')).toBe(105)
    expect(events.filter((e) => e.kind === 'enter').some((e) => 'durationMs' in e)).toBe(false)
  })

  it.each<['failed' | 'aborted', PhaseFn]>([
    ['failed', failsWith({ kind: 'phase-logic', detail: 'model refused' })],
    ['aborted', stopsWhenCancelled],
  ])('closes a phase that ends %s with a timed exit', async (outcome, run) => {
    const { ctx } = await makeHarness()
    tickClock()
    if (outcome === 'aborted') cancelAtPhaseStart()
    definePipeline({ kind: 'timed-end', phases: [{ name: 'p', run }], ...base })

    const result = expectRan(await runPipeline('timed-end', ctx))

    expect(result.outcome).toBe(outcome)
    expect(captureOf(result.actionId)?.phaseEvents).toEqual([
      { phase: 'p', kind: 'enter', at: expect.any(Number) },
      // The exit read's tick.
      { phase: 'p', kind: 'exit', at: expect.any(Number), durationMs: 5 },
    ])
  })

  it('leaves the enter of a phase that throws unmatched', async () => {
    const { ctx } = await makeHarness()
    async function* throws(): AsyncGenerator<never, PhaseResult> {
      throw new Error('phase broke')
    }
    definePipeline({
      kind: 'timed-throw',
      phases: [
        { name: 'first', run: noop },
        { name: 'second', run: throws },
      ],
      ...base,
    })

    const result = expectRan(await runPipeline('timed-throw', ctx))

    expect(result.error).toEqual({ kind: 'orchestrator', detail: 'phase broke' })
    expect(captureOf(result.actionId)?.phaseEvents.map((e) => [e.phase, e.kind])).toEqual([
      ['first', 'enter'],
      ['first', 'exit'],
      ['second', 'enter'],
    ])
  })

  it('records user-cancel for a cancelled run', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'reason-cancel',
      phases: [{ name: 'p', run: stopsWhenCancelled }],
      ...base,
    })
    cancelAtPhaseStart()

    const result = expectRan(await runPipeline('reason-cancel', ctx))

    expect(result.outcome).toBe('aborted')
    expect(captureOf(result.actionId)).toMatchObject({
      outcome: 'aborted',
      outcomeReason: 'user-cancel',
    })
  })

  it.each(FAILURES)(
    'records %s by its concise reason, while run_aborted keeps the cause',
    async (_label, error, reason) => {
      const { ctx } = await makeHarness()
      definePipeline({
        kind: 'reason-failed',
        phases: [{ name: 'p', run: failsWith(error) }],
        ...base,
      })

      const result = expectRan(await runPipeline('reason-failed', ctx))

      expect(captureOf(result.actionId)).toMatchObject({ outcome: 'failed', outcomeReason: reason })
      expect(runAbortedFields()).toMatchObject({ reason: 'phase-failure' })
    },
  )

  // App settings are at their defaults: the classifier has no profile assigned.
  it("records a pre-flight resolver failure's failure", async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'reason-preflight',
      phases: [{ name: 'classify', run: noop, resolves: [{ target: 'classifier' }] }],
      ...base,
    })

    const result = expectRan(await runPipeline('reason-preflight', ctx))

    expect(result.error).toMatchObject({ kind: 'config-resolver', failure: 'no-profile-assigned' })
    expect(captureOf(result.actionId)).toMatchObject({
      outcome: 'failed',
      outcomeReason: 'no-profile-assigned',
    })
  })

  it("records a throwing reversal's detail over the failure it replaced", async () => {
    const { ctx } = await makeHarness()
    refuseReversals()
    definePipeline({
      kind: 'reason-reversal',
      phases: [{ name: 'p', run: failsWith({ kind: 'phase-logic', detail: 'model refused' }) }],
      ...base,
    })

    const result = expectRan(await runPipeline('reason-reversal', ctx))

    expect(result.error).toEqual({
      kind: 'orchestrator',
      detail: 'reverse-replay failed: reverse failed',
    })
    expect(captureOf(result.actionId)?.outcomeReason).toBe('reverse-replay failed: reverse failed')
  })

  it("records a throwing reversal's detail over the cancel that started it", async () => {
    const { ctx } = await makeHarness()
    refuseReversals()
    definePipeline({
      kind: 'reason-cancel-reversal',
      phases: [{ name: 'p', run: stopsWhenCancelled }],
      ...base,
    })
    cancelAtPhaseStart()

    const result = expectRan(await runPipeline('reason-cancel-reversal', ctx))

    expect(runAbortedFields()).toMatchObject({ reason: 'user-cancel' })
    expect(captureOf(result.actionId)).toMatchObject({
      outcome: 'failed',
      outcomeReason: 'reverse-replay failed: reverse failed',
    })
  })

  // The contrived trigger chained-and-parallel.test.ts pins: the commit's registry read throws.
  it('keeps unwound for a run the orchestrator unwinds', async () => {
    const { ctx } = await makeHarness()
    async function* dropsRegistry(): AsyncGenerator<never, PhaseResult> {
      __resetRegistry()
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'reason-unwound',
      phases: [{ name: 'p', run: dropsRegistry }],
      ...base,
    })
    let actionId: string | undefined
    pipelineEventBus.subscribe('run_start', (e) => {
      actionId = e.actionId
    })

    await expect(startPipeline('reason-unwound', ctx).origin).rejects.toThrow()

    expect(captureOf(actionId!)).toMatchObject({ outcome: 'failed', outcomeReason: 'unwound' })
  })
})
