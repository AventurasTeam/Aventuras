import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  SQLITE_FAILURE_MESSAGES,
  type SqliteFailureKind,
  type SqliteFailureMessage,
} from '@/lib/actions/delta/__tests__/sqlite-failure-messages'
import type { GroupOutcome, PipelineAction } from '@/lib/actions/types'
import { pipelineRuns } from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'
import {
  definePipeline,
  emitDeltaGroup,
  pipelineEventBus,
  runPipeline,
  type PhaseEmittedEvent,
  type PhaseResult,
  type PipelineError,
  type RunCtx,
} from '@/lib/pipeline'

import { expectRan, makeHarness, resetSingletons } from './harness'

const base = { affordance: 'invisible', gateBehavior: 'hard-gate', concurrencyPolicy: {} } as const

const WRITE_FIELDS = ['tableName', 'targetId', 'constraintViolated'] as const

type Phase = () => AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined>

function capturedFailure(
  platform: SqliteFailureMessage['platform'],
  kind: SqliteFailureKind,
): SqliteFailureMessage {
  const found = SQLITE_FAILURE_MESSAGES.find((m) => m.platform === platform && m.kind === kind)
  if (found === undefined) throw new Error(`no ${platform} ${kind} capture`)
  return found
}

const createCharacter = (id: string): PipelineAction => ({
  kind: 'createEntity',
  source: 'ai_classifier',
  payload: {
    entry: {
      id,
      branchId: 'b1',
      kind: 'character',
      name: id,
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    },
  },
})

const updateMissingLore: PipelineAction = {
  kind: 'updateLore',
  source: 'chapter_close',
  payload: {
    branchId: 'b1',
    id: 'lore_missing',
    patch: { body: 'Never written.' },
    proseEntryId: null,
  },
}

const writes = (action: PipelineAction): Phase =>
  async function* (): ReturnType<Phase> {
    yield { type: 'delta_emitted', action }
    return { status: 'completed' }
  }

const writesGroup = (actions: readonly PipelineAction[]): Phase =>
  async function* (): ReturnType<Phase> {
    yield* emitDeltaGroup(actions, 'entry_end')
    return { status: 'completed' }
  }

const failsWith = (error: PipelineError): Phase =>
  async function* (): ReturnType<Phase> {
    return { status: 'failed', error }
  }

// Refuses only the delta write: the reversal's marker-only commit also uses runInTransaction.
function refusingDeltaWrites(ctx: RunCtx, cause: Error): { ctx: RunCtx; refusals: () => number } {
  let refusals = 0
  return {
    ctx: {
      ...ctx,
      runInTransaction: (ops) => {
        if (!ops.some((op) => /^insert into "deltas"/.test(op.sql)))
          return ctx.runInTransaction(ops)
        refusals += 1
        return Promise.reject(cause)
      },
    },
    refusals: () => refusals,
  }
}

const refusingEveryWrite = (ctx: RunCtx, cause: Error): RunCtx => ({
  ...ctx,
  runInTransaction: () => Promise.reject(cause),
})

const fieldsOf = (kind: string) =>
  getDiagnosticsSnapshot().logEntries.find((e) => e.kind === kind)?.fields

function expectNoWriteFields(fields: Record<string, unknown> | undefined): void {
  expect(fields).toBeDefined()
  for (const key of WRITE_FIELDS) expect(fields).not.toHaveProperty(key)
}

describe("an action-layer error's write fields: the types", () => {
  it('takes a table with its constraint, a row only beside both, and a table alone on a refusal', () => {
    const failed = { kind: 'action-layer', detail: 'd' } as const
    const errors: PipelineError[] = [
      failed,
      { ...failed, tableName: 'entities' },
      {
        ...failed,
        tableName: 'entities',
        targetId: 'char_1',
        constraintViolated: 'NOT NULL entities.name',
      },
      { ...failed, constraintViolated: 'CHECK entities_lead_character' },
      // @ts-expect-error a row with neither its table nor a constraint
      { ...failed, targetId: 'char_1' },
      // @ts-expect-error a refusal naming a row
      { ...failed, tableName: 'entities', targetId: 'char_1' },
      // @ts-expect-error a row beside a constraint that names no table
      { ...failed, targetId: 'char_1', constraintViolated: 'FOREIGN KEY' },
      // @ts-expect-error a column's constraint without the column's table
      { ...failed, constraintViolated: 'UNIQUE entities.branch_id, entities.id' },
      // @ts-expect-error a table beside a constraint that names none
      { ...failed, tableName: 'entities', constraintViolated: "UNIQUE index 'entities_name_uniq'" },
      // @ts-expect-error a kind the parser never gives
      { ...failed, constraintViolated: 'PRIMARY KEY entities.id' },
    ]
    expect(errors).toHaveLength(10)
  })
})

describe("a refused write's fields on the run's log entries", () => {
  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    resetSingletons()
  })

  it("logs a refused delta's table, row and constraint on phase_exception and run_aborted", async () => {
    const { db, ctx } = await makeHarness()
    const failure = capturedFailure('desktop', 'unique-primary-key')
    expect(failure.expected.tableName).toBe('entities')
    const refusing = refusingDeltaWrites(ctx, new Error(failure.message))
    const completed: unknown[] = []
    pipelineEventBus.subscribe('run_complete', (e) => {
      completed.push(e.error)
    })
    definePipeline({
      kind: 'write-refused',
      phases: [{ name: 'p', run: writes(createCharacter('char_1')) }],
      ...base,
    })

    const result = expectRan(await runPipeline('write-refused', refusing.ctx))

    const write = { ...failure.expected, targetId: 'char_1' }
    expect(fieldsOf('pipeline.phase_exception')).toMatchObject({
      errorKind: 'action-layer',
      errorDetail: failure.message,
      ...write,
    })
    expect(fieldsOf('pipeline.run_aborted')).toMatchObject({ errorKind: 'action-layer', ...write })
    expect(result.error).toStrictEqual({ kind: 'action-layer', detail: failure.message, ...write })
    expect(completed).toStrictEqual([result.error])
    expect(refusing.refusals()).toBe(1)
    const [marker] = await db
      .select()
      .from(pipelineRuns)
      .where(eq(pipelineRuns.runId, result.runId))
    expect(marker.outcome).toBe('failed')
  })

  it("logs a refused group's fields from the group's catch", async () => {
    const { ctx } = await makeHarness()
    const failure = capturedFailure('android', 'unique-primary-key')
    expect(failure.expected.tableName).toBe('entities')
    definePipeline({
      kind: 'group-refused',
      phases: [{ name: 'p', run: writesGroup([createCharacter('char_1')]) }],
      ...base,
    })

    const result = expectRan(
      await runPipeline('group-refused', refusingDeltaWrites(ctx, new Error(failure.message)).ctx),
    )

    const write = { ...failure.expected, targetId: 'char_1' }
    expect(fieldsOf('pipeline.phase_exception')).toMatchObject(write)
    expect(fieldsOf('pipeline.run_aborted')).toMatchObject(write)
    expect(result.error).toStrictEqual({ kind: 'action-layer', detail: failure.message, ...write })
  })

  it('leaves out the keys a failure naming no table or row does not have', async () => {
    const { ctx } = await makeHarness()
    const failure = capturedFailure('desktop', 'foreign-key')
    definePipeline({
      kind: 'table-unnamed',
      phases: [{ name: 'p', run: writes(createCharacter('char_1')) }],
      ...base,
    })

    const result = expectRan(
      await runPipeline('table-unnamed', refusingDeltaWrites(ctx, new Error(failure.message)).ctx),
    )

    for (const kind of ['pipeline.phase_exception', 'pipeline.run_aborted']) {
      const fields = fieldsOf(kind)
      expect(fields).toHaveProperty('constraintViolated', 'FOREIGN KEY')
      expect(fields).not.toHaveProperty('tableName')
      expect(fields).not.toHaveProperty('targetId')
    }
    expect(result.error).toStrictEqual({
      kind: 'action-layer',
      detail: failure.message,
      constraintViolated: 'FOREIGN KEY',
    })
  })

  it('carries none on run_aborted when the reversal throws, and keeps them on phase_exception', async () => {
    const { ctx } = await makeHarness()
    const failure = capturedFailure('desktop', 'unique-primary-key')
    definePipeline({
      kind: 'reversal-throws',
      phases: [{ name: 'p', run: writes(createCharacter('char_1')) }],
      ...base,
    })

    const result = expectRan(
      await runPipeline('reversal-throws', refusingEveryWrite(ctx, new Error(failure.message))),
    )

    expect(fieldsOf('pipeline.phase_exception')).toMatchObject({
      ...failure.expected,
      targetId: 'char_1',
    })
    expect(result.error?.kind).toBe('orchestrator')
    const aborted = fieldsOf('pipeline.run_aborted')
    expect(aborted).toMatchObject({ errorKind: 'orchestrator' })
    expectNoWriteFields(aborted)
  })

  it('carries none for an action its handler refuses', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'action-refused',
      phases: [{ name: 'p', run: writes(updateMissingLore) }],
      ...base,
    })

    const result = expectRan(await runPipeline('action-refused', ctx))

    expect(result.error).toStrictEqual({
      kind: 'action-layer',
      detail: expect.stringContaining('lore_missing'),
    })
    expectNoWriteFields(fieldsOf('pipeline.phase_exception'))
    expectNoWriteFields(fieldsOf('pipeline.run_aborted'))
  })

  it('carries none on run_aborted for a returned action-layer failure naming a table and no constraint', async () => {
    const { ctx } = await makeHarness()
    definePipeline({
      kind: 'returned-refusal',
      phases: [
        {
          name: 'p',
          run: failsWith({
            kind: 'action-layer',
            detail: 'retrieval reset refused',
            tableName: 'happening_awareness',
          }),
        },
      ],
      ...base,
    })

    expectRan(await runPipeline('returned-refusal', ctx))

    const aborted = fieldsOf('pipeline.run_aborted')
    expect(aborted).toMatchObject({
      errorKind: 'action-layer',
      errorDetail: 'retrieval reset refused',
    })
    expectNoWriteFields(aborted)
  })
})
