import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { applyDeltaAction } from '@/lib/actions/delta/apply-delta-action'
import { withKeyLock } from '@/lib/actions/delta/key-lock'
import { rowLock } from '@/lib/actions/delta/row-locks'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { entities } from '@/lib/db'
import {
  definePipeline,
  ensurePeriodicClassifierPipelineRegistered,
  runPipeline,
  type BlockingKind,
  type PhaseContext,
  type PhaseResult,
} from '@/lib/pipeline'
import { checkConcurrencyContract } from '@/lib/pipeline/runtime/concurrency'
import { awaitRunTerminal, generationStore, type RunState } from '@/lib/stores'

import { expectRan, makeHarness, resetSingletons } from './harness'

const base = { affordance: 'invisible', gateBehavior: 'hard-gate' } as const

async function* noop(): AsyncGenerator<never, PhaseResult> {
  return { status: 'completed' }
}

describe('runPipeline concurrency entry + coordination', () => {
  beforeEach(() => resetSingletons())
  afterEach(() => resetSingletons())

  it("runs a hard-gate run's phases only after a user write parked on a row lock commits", async () => {
    const { db, ctx } = await makeHarness()
    const id = 'char_00000000-0000-4000-8000-0000000000c1'
    await db.insert(entities).values({
      id,
      branchId: 'b1',
      kind: 'character',
      name: 'Cora',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const held = withKeyLock(rowLock('entities')({ branchId: 'b1', id }), () => gate)
    // Past the gate check already, as a Save that dispatched just before the turn started.
    const userWrite = applyDeltaAction(
      {
        action: {
          kind: 'updateEntity',
          source: 'user_edit',
          payload: { branchId: 'b1', id, patch: { description: 'from the user' } },
        },
        actionId: 'act_user',
        branchId: 'b1',
      },
      ctx,
    )
    let seen: string | null | undefined
    async function* reads(): AsyncGenerator<never, PhaseResult> {
      const [row] = await db
        .select({ description: entities.description })
        .from(entities)
        .where(eq(entities.id, id))
      seen = row?.description
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'gated-reader',
      phases: [{ name: 'p', run: reads }],
      affordance: 'invisible',
      gateBehavior: 'hard-gate',
      concurrencyPolicy: {},
    })

    const run = runPipeline('gated-reader', ctx)
    // The lock and the test db run in microtasks, so a timer turn is past a run that didn't wait.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(seen).toBeUndefined()

    release()
    await held
    expect(await userWrite).toMatchObject({ status: 'ok' })
    expect(expectRan(await run).outcome).toBe('completed')
    expect(seen).toBe('from the user')
  })

  // Against the policy the classifier actually registers, not a stand-in. per-turn's own
  // blockedBy is pinned by per-turn.test.ts.
  it('blocks a second classifier, and a classifier during a close', () => {
    ensurePeriodicClassifierPipelineRegistered()
    const inflight = (kind: string): Map<string, RunState> =>
      new Map([[`r_${kind}`, { runId: `r_${kind}`, kind } as RunState]])

    expect(
      checkConcurrencyContract(PERIODIC_CLASSIFIER_KIND, inflight(PERIODIC_CLASSIFIER_KIND), false),
    ).toMatchObject({ kind: 'blocked' })
    expect(
      checkConcurrencyContract(PERIODIC_CLASSIFIER_KIND, inflight('chapter-close'), false),
    ).toMatchObject({ kind: 'blocked' })
  })

  it('refuses an interruptible start inside a prose reversal, and only that start', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'memory-run',
      phases: [{ name: 'p', run: noop }],
      ...base,
      interruptible: 'pass',
      concurrencyPolicy: {},
    })
    definePipeline({
      kind: 'plain',
      phases: [{ name: 'p', run: noop }],
      ...base,
      concurrencyPolicy: {},
    })

    generationStore.setReversalInProgress(true)
    expect(await runPipeline('memory-run', ctx)).toEqual({
      outcome: 'rejected',
      blockedBy: 'reversal',
    })
    expect(generationStore.getTxState().runs.size).toBe(0)
    expect(expectRan(await runPipeline('plain', ctx)).outcome).toBe('completed')

    generationStore.setReversalInProgress(false)
    expect(expectRan(await runPipeline('memory-run', ctx)).outcome).toBe('completed')
  })

  it('rejects a start blocked by an in-flight run of a blocking kind', async () => {
    const { ctx } = await makeHarness()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    async function* waits(): AsyncGenerator<never, PhaseResult> {
      await gate
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'solo',
      phases: [{ name: 'p', run: waits }],
      concurrencyPolicy: { blockedBy: ['solo' as BlockingKind] },
      ...base,
    })

    const inflight = runPipeline('solo', ctx) // sync-reserves 'solo', then hangs on the gate
    const blocked = await runPipeline('solo', ctx)
    expect(blocked).toEqual({ outcome: 'rejected', blockedBy: 'solo' })

    release()
    expect(expectRan(await inflight).outcome).toBe('completed')
  })

  it('awaitRunTerminal(cancel) aborts the in-flight run and resolves on its terminal', async () => {
    const { ctx } = await makeHarness()
    async function* waits({ abortSignal }: PhaseContext): AsyncGenerator<never, PhaseResult> {
      await new Promise<void>((resolve) => {
        if (abortSignal.aborted) resolve()
        else abortSignal.addEventListener('abort', () => resolve(), { once: true })
      })
      return { status: abortSignal.aborted ? 'aborted' : 'completed' }
    }
    definePipeline({
      kind: 'bg',
      phases: [{ name: 'p', run: waits }],
      concurrencyPolicy: {},
      ...base,
    })

    const inflight = runPipeline('bg', ctx)
    await awaitRunTerminal('bg', 'b1', 'cancel')
    expect(expectRan(await inflight).outcome).toBe('aborted')
    expect(generationStore.getTxState().runs.size).toBe(0)
  })

  it('awaitRunTerminal(finish) awaits the natural commit without aborting', async () => {
    const { ctx } = await makeHarness()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    async function* waits(): AsyncGenerator<never, PhaseResult> {
      await gate
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'bg',
      phases: [{ name: 'p', run: waits }],
      concurrencyPolicy: {},
      ...base,
    })

    const inflight = runPipeline('bg', ctx)
    let resolved = false
    const waiter = awaitRunTerminal('bg', 'b1', 'finish').then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false) // still running — finish does not abort
    release()
    await waiter
    expect(resolved).toBe(true)
    expect(expectRan(await inflight).outcome).toBe('completed')
  })

  it('awaitRunTerminal no-ops when no run of the kind is in flight', async () => {
    await expect(awaitRunTerminal('absent', 'b1', 'cancel')).resolves.toBeUndefined()
  })

  it('start-after-yields aborts the yielding run before starting the incoming one', async () => {
    const { ctx } = await makeHarness()
    // bg only ends by abort; pre-check aborted so a yield that fires before the
    // phase registers its listener isn't missed.
    async function* bgPhase({ abortSignal }: PhaseContext): AsyncGenerator<never, PhaseResult> {
      await new Promise<void>((resolve) => {
        if (abortSignal.aborted) resolve()
        else abortSignal.addEventListener('abort', () => resolve(), { once: true })
      })
      return { status: abortSignal.aborted ? 'aborted' : 'completed' }
    }
    async function* fgPhase(): AsyncGenerator<never, PhaseResult> {
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'bg',
      phases: [{ name: 'p', run: bgPhase }],
      concurrencyPolicy: { yieldsTo: ['fg'] },
      ...base,
    })
    definePipeline({
      kind: 'fg',
      phases: [{ name: 'p', run: fgPhase }],
      concurrencyPolicy: {},
      ...base,
    })

    const bg = runPipeline('bg', ctx)
    const fg = expectRan(await runPipeline('fg', ctx))
    expect(fg.outcome).toBe('completed')
    expect((await bg).outcome).toBe('aborted') // bg was yielded (aborted) before fg started
  })

  it('start-after-yields re-checks after the wait: a blocker that slips in rejects the start', async () => {
    const { ctx } = await makeHarness()
    let releaseBlocker!: () => void
    const blockerGate = new Promise<void>((r) => {
      releaseBlocker = r
    })
    let blockerInflight: Promise<unknown> | undefined
    let entered!: () => void
    const bgInPhase = new Promise<void>((r) => {
      entered = r
    })

    async function* blockerPhase(): AsyncGenerator<never, PhaseResult> {
      await blockerGate
      return { status: 'completed' }
    }
    // While fg awaits bg's terminal (the yield), bg slips a 'blocker' run into
    // txState — a kind fg.blockedBy lists. A stale entry path reserves fg anyway;
    // a correct one re-checks after the wait and rejects it.
    async function* bgPhase({ abortSignal }: PhaseContext): AsyncGenerator<never, PhaseResult> {
      entered()
      await new Promise<void>((resolve) => {
        if (abortSignal.aborted) resolve()
        else abortSignal.addEventListener('abort', () => resolve(), { once: true })
      })
      blockerInflight = runPipeline('blocker', ctx)
      return { status: 'aborted' }
    }
    async function* fgPhase(): AsyncGenerator<never, PhaseResult> {
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'blocker',
      phases: [{ name: 'p', run: blockerPhase }],
      concurrencyPolicy: {},
      ...base,
    })
    definePipeline({
      kind: 'bg',
      phases: [{ name: 'p', run: bgPhase }],
      concurrencyPolicy: { yieldsTo: ['fg'] },
      ...base,
    })
    definePipeline({
      kind: 'fg',
      phases: [{ name: 'p', run: fgPhase }],
      concurrencyPolicy: { blockedBy: ['blocker' as BlockingKind] },
      ...base,
    })

    const bg = runPipeline('bg', ctx)
    // A run cancelled before its phases never enters them, and only bg's phase starts the blocker.
    await bgInPhase
    const fg = await runPipeline('fg', ctx)
    expect(fg).toEqual({ outcome: 'rejected', blockedBy: 'blocker' })
    expect((await bg).outcome).toBe('aborted')

    releaseBlocker()
    await blockerInflight
  })

  it('two non-blocking runs keep isolated context across interleaving', async () => {
    const { ctx } = await makeHarness()
    let releaseA!: () => void
    const aGate = new Promise<void>((r) => {
      releaseA = r
    })
    const seen: { phase: string; actionId: string; who: unknown }[] = []

    // A reads its context, parks, then re-reads after resume. Under the old global
    // active-run, the second read would see B (which started and finished meanwhile);
    // with run-scoped context it stays A's.
    async function* aPhase(ac: PhaseContext): AsyncGenerator<never, PhaseResult> {
      ac.intermediates.who = 'A'
      seen.push({ phase: 'A:before', actionId: ac.actionId, who: ac.intermediates.who })
      await aGate
      seen.push({ phase: 'A:after', actionId: ac.actionId, who: ac.intermediates.who })
      return { status: 'completed' }
    }
    async function* bPhase(bc: PhaseContext): AsyncGenerator<never, PhaseResult> {
      bc.intermediates.who = 'B'
      seen.push({ phase: 'B', actionId: bc.actionId, who: bc.intermediates.who })
      return { status: 'completed' }
    }
    definePipeline({
      kind: 'A',
      phases: [{ name: 'p', run: aPhase }],
      concurrencyPolicy: {},
      ...base,
    })
    definePipeline({
      kind: 'B',
      phases: [{ name: 'p', run: bPhase }],
      concurrencyPolicy: {},
      ...base,
    })

    const aRun = runPipeline('A', ctx) // starts, parks on aGate
    const bRun = expectRan(await runPipeline('B', ctx)) // runs to completion while A parks
    releaseA()
    const aResult = expectRan(await aRun)

    const aBefore = seen.find((s) => s.phase === 'A:before')!
    const aAfter = seen.find((s) => s.phase === 'A:after')!
    const b = seen.find((s) => s.phase === 'B')!

    expect(aResult.actionId).not.toBe(bRun.actionId)
    expect(aBefore.actionId).toBe(aResult.actionId)
    expect(aAfter.actionId).toBe(aResult.actionId) // not clobbered by B's interleaving
    expect(aAfter.who).toBe('A') // intermediates isolated — B's write didn't bleed in
    expect(b.actionId).toBe(bRun.actionId)
  })
})
