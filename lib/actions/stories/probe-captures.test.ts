import type { DatabaseSync } from 'node:sqlite'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DbCtx } from '@/lib/db'
import { __resetCaptureChanges, onCapturesChanged, writeProbeCapture } from '@/lib/probe'
import { captureInput, seededDb } from '@/lib/probe/__tests__/fixtures'
import { generationStore, isUserEditBlocked, resetAllStores, type RunState } from '@/lib/stores'

import { clearProbeCaptures, deleteProbeCapture } from './probe-captures'

// seededDb's st_1 holds br_a and br_b, and st_2 holds br_c. One id stands on two branches.
const SEEDED = [
  ['br_a', 'pc_1'],
  ['br_a', 'pc_2'],
  ['br_b', 'pc_1'],
  ['br_c', 'pc_3'],
] as const

async function setup(): Promise<{ ctx: DbCtx; sqlite: DatabaseSync }> {
  const { db, sqlite, runInTransaction } = await seededDb()
  for (const [branchId, id] of SEEDED)
    expect(await writeProbeCapture({ runInTransaction }, captureInput({ branchId, id }))).toBe(
      'written',
    )
  return { ctx: { db, runInTransaction }, sqlite }
}

function capturesIn(sqlite: DatabaseSync): string[] {
  const rows = sqlite
    .prepare('SELECT branch_id, id FROM probe_captures ORDER BY branch_id, id')
    .all() as { branch_id: string; id: string }[]
  return rows.map(({ branch_id, id }) => `${branch_id}/${id}`)
}

function startHardGateRun(): void {
  generationStore.startRun({
    runId: 'run_turn',
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: 'act_turn',
    storyId: 'st_1',
    branchId: 'br_a',
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  } satisfies RunState)
}

/** Each action, and what it leaves of SEEDED. */
const ACTIONS: [name: string, run: (ctx: DbCtx) => Promise<void>, left: string[]][] = [
  [
    'deleteProbeCapture',
    (ctx) => deleteProbeCapture({ branchId: 'br_a', captureId: 'pc_1' }, ctx),
    ['br_a/pc_2', 'br_b/pc_1', 'br_c/pc_3'],
  ],
  ['clearProbeCaptures', (ctx) => clearProbeCaptures({ storyId: 'st_1' }, ctx), ['br_c/pc_3']],
]

beforeEach(() => {
  resetAllStores()
})

afterEach(() => {
  __resetCaptureChanges()
})

describe('the capture deletes', () => {
  // The test db commits synchronously, so only a held batch shows a signal raised before it.
  it.each(ACTIONS)(
    '%s removes its own rows alone, and raises the signal once they are gone',
    async (_name, run, left) => {
      const { ctx, sqlite } = await setup()
      let commit = (): void => {}
      const committed = new Promise<void>((resolve) => {
        commit = resolve
      })
      const held: DbCtx = {
        ...ctx,
        runInTransaction: async (ops) => {
          await committed
          await ctx.runInTransaction(ops)
        },
      }
      const heard: string[][] = []
      onCapturesChanged(() => {
        heard.push(capturesIn(sqlite))
      })

      const pending = run(held)
      expect(heard).toEqual([])
      commit()
      await pending

      expect(heard).toEqual([left])
      expect(capturesIn(sqlite)).toEqual(left)
    },
  )

  // memory-probe.md → Surfaces: nothing here waits for a running turn.
  it.each(ACTIONS)('%s runs while a run holds the edit gate', async (_name, run, left) => {
    const { ctx, sqlite } = await setup()
    startHardGateRun()
    expect(isUserEditBlocked(generationStore.getTxState())).toBe(true)

    await run(ctx)

    expect(capturesIn(sqlite)).toEqual(left)
  })

  it.each(ACTIONS)('%s rejects a failed write, the signal silent', async (_name, run) => {
    const { ctx, sqlite } = await setup()
    const before = capturesIn(sqlite)
    const heard = vi.fn()
    onCapturesChanged(heard)
    const failing: DbCtx = {
      ...ctx,
      runInTransaction: () => Promise.reject(new Error('disk full')),
    }

    await expect(run(failing)).rejects.toThrow('disk full')

    expect(heard).not.toHaveBeenCalled()
    expect(capturesIn(sqlite)).toEqual(before)
  })

  it('resolves for a capture already gone, and still raises the signal', async () => {
    const { ctx, sqlite } = await setup()
    const before = capturesIn(sqlite)
    const heard = vi.fn()
    onCapturesChanged(heard)

    await deleteProbeCapture({ branchId: 'br_a', captureId: 'pc_gone' }, ctx)

    expect(heard).toHaveBeenCalledTimes(1)
    expect(capturesIn(sqlite)).toEqual(before)
  })
})
