import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { idleStatus, PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  branches,
  chapters,
  characterRelationships,
  deltas,
  emptyEntityState,
  entities,
  happeningInvolvements,
  happenings,
  pipelineRuns,
  stories,
  storyEntries,
  type Delta,
  type NewEntity,
  type StoryEntry,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  CHAPTER_CLOSE_KIND,
  CLASSIFIER_HELD,
  isClassifierHeld,
  PER_TURN_KIND,
  pipelineEventBus,
  startPipeline,
  SUGGESTION_REFRESH_KIND,
} from '@/lib/pipeline'
import {
  awaitRunTerminal,
  currentStoryStore,
  entitiesStore,
  entriesStore,
  generationStore,
  hydrateAppSettings,
  undoRedoStore,
  type RunState,
} from '@/lib/stores'

import { branchEntries, openStory, sseFetch, WORKING_CONFIG } from './__tests__/fixtures'
import { registerStandInClose } from './__tests__/stand-in-close'
import {
  failReversalsOf,
  registerStandInPass,
  registerStoreOnlyRun,
  runningPass,
} from './__tests__/stand-in-pass'
import { regenerateTurn } from './regenerate-turn'
import { submitTurn } from './submit-turn'
import { expectRan, makeHarness, resetSingletons } from '../../pipeline/__tests__/harness'
import { applyDeltaAction } from '../delta/apply-delta-action'
import { __redoGroupForTest } from '../delta/redo'
import {
  DeltaReplayError,
  ReversalIntegrityError,
  type reverseAndPruneDeltaRows,
} from '../delta/reverse-replay'
import { setBranchLead } from '../stories/set-lead'
import {
  getRollbackCounts,
  resolveSweep,
  updateStoryEntryContent,
  type RollbackCounts,
} from '../story-entries/operational'
import { undoLastAction } from '../story-entries/undo'
import type { PipelineAction } from '../types'

vi.mock('@/lib/retrieval', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const { retrievalSuccess } = await import('@/lib/retrieval/__tests__/outcome')
  return { ...actual, runRetrieval: vi.fn(async () => retrievalSuccess()) }
})

// The retrieval phase resolves the story's embedder live; no bridge exists here to list through.
vi.mock('@/lib/embedder/local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [installedModel('Xenova/all-MiniLM-L6-v2')]),
  }
})

// Lets a test observe the regenerate reaching the settle boundary; the real settle still runs.
const settleProbe = vi.hoisted(() => ({ onEnter: null as (() => void) | null }))
vi.mock('../delta/apply-delta-action', async (importOriginal) => {
  const actual = await importOriginal<
    Record<string, unknown> & { settleUserWrites: () => Promise<void> }
  >()
  return {
    ...actual,
    settleUserWrites: () => {
      const enter = settleProbe.onEnter
      settleProbe.onEnter = null
      enter?.()
      return actual.settleUserWrites()
    },
  }
})

// Seam into one sweep inside the real regenerateTurn flow, to observe sweep order or fail one sweep
// only. `set.rows` identifies the sweep; abortRun's unwind (reverseReplayDeltas) bypasses it.
const sweepHook = vi.hoisted(() => ({
  onSweep: null as ((rows: readonly { id: string }[]) => void) | null,
}))
// Armed only across the call under test: undo / redo / rollback sweep through
// the same function, so a hook left live would fire on those too.
async function withSweepHook<T>(
  onSweep: NonNullable<typeof sweepHook.onSweep>,
  body: () => Promise<T>,
): Promise<T> {
  sweepHook.onSweep = onSweep
  try {
    return await body()
  } finally {
    sweepHook.onSweep = null
  }
}
vi.mock('../delta/reverse-replay', async (importOriginal) => {
  const actual = await importOriginal<
    Record<string, unknown> & { reverseAndPruneDeltaRows: typeof reverseAndPruneDeltaRows }
  >()
  const hooked: typeof reverseAndPruneDeltaRows = (...args) => {
    sweepHook.onSweep?.(args[0].rows)
    return actual.reverseAndPruneDeltaRows(...args)
  }
  return { ...actual, reverseAndPruneDeltaRows: hooked }
})

const ENTRY = (
  id: string,
  position: number,
  kind: StoryEntry['kind'],
  content: string,
): StoryEntry => ({
  id,
  branchId: 'b1',
  position,
  kind,
  content,
  contentTokens: null,
  chapterId: null,
  metadata: null,
  createdAt: position,
})

const DELTA = (
  id: string,
  actionId: string,
  targetTable: string,
  targetId: string,
  entryId: string | null,
  source: Delta['source'],
  logPosition: number,
): Delta => ({
  id,
  branchId: 'b1',
  actionId,
  op: 'create' as const,
  targetTable,
  targetId,
  entryId,
  source,
  undoPayload: null,
  logPosition,
  encodingVersion: 1,
  createdAt: logPosition,
})

// opening(1) u1(2) r1(3) u2(4) r2(5); log: turn deltas 1-4, then a catch-up
// classifier pass at 5-6 whose facts anchor to r1 (survives) and r2 (goes).
async function seedTwoTurnsWithCatchUp(ctx: Awaited<ReturnType<typeof makeHarness>>['ctx']) {
  const rows = [
    ENTRY('e_opening', 1, 'opening', 'once upon a time'),
    ENTRY('e_u1', 2, 'user_action', 'I water the horse.'),
    ENTRY('e_r1', 3, 'ai_reply', 'The horse drinks.'),
    ENTRY('e_u2', 4, 'user_action', 'I cross the bridge.'),
    ENTRY('e_r2', 5, 'ai_reply', 'The bridge groans.'),
  ]
  for (const row of rows) await ctx.db.insert(storyEntries).values(row)
  await ctx.db.insert(happenings).values([
    { id: 'h_a', branchId: 'b1', title: 'Horse watered', createdAt: 6, updatedAt: 6 },
    { id: 'h_b', branchId: 'b1', title: 'Bridge crossed', createdAt: 6, updatedAt: 6 },
  ])
  await ctx.db
    .insert(deltas)
    .values([
      DELTA('d_u1', 'act_t1', 'story_entries', 'e_u1', 'e_u1', 'user_edit', 1),
      DELTA('d_r1', 'act_t1', 'story_entries', 'e_r1', 'e_r1', 'ai_classifier', 2),
      DELTA('d_u2', 'act_t2', 'story_entries', 'e_u2', 'e_u2', 'user_edit', 3),
      DELTA('d_r2', 'act_t2', 'story_entries', 'e_r2', 'e_r2', 'ai_classifier', 4),
      DELTA('d_fa', 'act_cls', 'happenings', 'h_a', 'e_r1', 'periodic_classifier', 5),
      DELTA('d_fb', 'act_cls', 'happenings', 'h_b', 'e_r2', 'periodic_classifier', 6),
    ])
  await ctx.db
    .update(branches)
    .set({
      classifierStatus: {
        state: 'idle',
        lastSuccessAt: 6,
        lastError: null,
        processedThrough: 5,
      },
    })
    .where(eq(branches.id, 'b1'))
  entriesStore.hydrate('b1', rows)
}

async function watermark(ctx: Awaited<ReturnType<typeof makeHarness>>['ctx']) {
  const [row] = await ctx.db.select().from(branches).where(eq(branches.id, 'b1'))
  return row.classifierStatus?.processedThrough
}

describe('regenerateTurn', () => {
  beforeEach(() => {
    resetSingletons()
    vi.stubGlobal('fetch', sseFetch(['A new take.']))
  })
  afterEach(() => {
    sweepHook.onSweep = null
    vi.unstubAllGlobals()
    resetSingletons()
  })

  it('terminal reply: reverses the take + anchored facts, keeps the user action, streams a fresh-action_id reply', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')

    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => ({ id: r.id, kind: r.kind }))).toEqual([
      { id: 'e_opening', kind: 'opening' },
      { id: 'e_u1', kind: 'user_action' },
      { id: 'e_r1', kind: 'ai_reply' },
      { id: 'e_u2', kind: 'user_action' },
      { id: rows[4].id, kind: 'ai_reply' },
    ])
    expect(rows[4].id).not.toBe('e_r2')
    expect(rows[4].content).toBe('A new take.')
    expect(rows[4].position).toBe(5)

    // Survival anchor: the fact about the surviving turn stays, r2's goes.
    const facts = await ctx.db.select().from(happenings)
    expect(facts.map((f) => f.id)).toEqual(['h_a'])

    // Watermark clamped to position(B) - 1 = position(e_u2).
    expect(await watermark(ctx)).toBe(4)

    // Fresh action_id on the new take; the user action keeps its old group.
    const [newCreate] = await ctx.db
      .select()
      .from(deltas)
      .where(and(eq(deltas.targetId, rows[4].id), eq(deltas.op, 'create')))
    expect(newCreate.actionId).not.toBe('act_t2')
    const [uaCreate] = await ctx.db.select().from(deltas).where(eq(deltas.targetId, 'e_u2'))
    expect(uaCreate.actionId).toBe('act_t2')

    // What the host re-submits on Retry / restores as a draft.
    expect(regen.userActionContent).toBe('I cross the bridge.')
  })

  it('stamps the new reply with the lead the sweep leaves, and the user action keeps its own', async () => {
    const KAEL = 'char_00000000-0000-4000-8000-000000000001'
    const MIRA = 'char_00000000-0000-4000-8000-000000000002'
    const VORNE = 'char_00000000-0000-4000-8000-000000000003'
    const character = (id: string, name: string, isLead: 0 | 1): NewEntity => ({
      id,
      branchId: 'b1',
      kind: 'character',
      name,
      status: 'active',
      injectionMode: 'auto',
      state: emptyEntityState('character'),
      isLead,
      createdAt: 1,
      updatedAt: 1,
    })
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    // Three ids: the action's stamp (Vorne), the lead the set leaves (Mira) and the lead the sweep
    // restores (Kael), so the new reply's stamp can only be the run's own read after the sweep.
    await db
      .update(storyEntries)
      .set({
        metadata: { sceneEntities: [], currentLocationId: null, worldTime: 0, leadId: VORNE },
      })
      .where(eq(storyEntries.id, 'e_u2'))
    await db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
    await openStory(db, 's1', 'b1', { lead: false })
    await db
      .insert(entities)
      .values([
        character(KAEL, 'Kael', 1),
        character(MIRA, 'Mira', 0),
        character(VORNE, 'Vorne', 0),
      ])
    entitiesStore.hydrate('b1', (await db.select().from(entities)) as never)
    await hydrateAppSettings(async () => WORKING_CONFIG)
    // A World edit after the reply, logged with no entry: the regenerate's sweep reverses it.
    expect(await setBranchLead('b1', MIRA, ctx)).toEqual({ status: 'ok' })

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(
      await db.select({ id: entities.id }).from(entities).where(eq(entities.isLead, 1)),
    ).toEqual([{ id: KAEL }])
    const [reply] = await db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.position, 5)))
    expect(reply.kind).toBe('ai_reply')
    expect(reply.id).not.toBe('e_r2')
    expect(reply.metadata?.leadId).toBe(KAEL)
    const [action] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'e_u2'))
    expect(action.metadata?.leadId).toBe(VORNE)
  })

  it('stamps no lead on the new reply when the sweep leaves none, whatever the action carries', async () => {
    const VORNE = 'char_00000000-0000-4000-8000-000000000003'
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await db
      .update(storyEntries)
      .set({
        metadata: { sceneEntities: [], currentLocationId: null, worldTime: 0, leadId: VORNE },
      })
      .where(eq(storyEntries.id, 'e_u2'))
    // The run reads the store's tail, so the stamp goes there too.
    entriesStore.hydrate('b1', (await db.select().from(storyEntries)) as never)
    await db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
    await openStory(db, 's1', 'b1', { lead: false })
    await db.insert(entities).values({
      id: VORNE,
      branchId: 'b1',
      kind: 'character',
      name: 'Vorne',
      status: 'active',
      injectionMode: 'auto',
      state: emptyEntityState('character'),
      isLead: 0,
      createdAt: 1,
      updatedAt: 1,
    })
    entitiesStore.hydrate('b1', (await db.select().from(entities)) as never)
    await hydrateAppSettings(async () => WORKING_CONFIG)
    // A World edit after the reply, logged with no entry: the lead check passes on it, then the
    // sweep reverses it and the run starts with no lead.
    expect(await setBranchLead('b1', VORNE, ctx)).toEqual({ status: 'ok' })

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(
      await db.select({ id: entities.id }).from(entities).where(eq(entities.isLead, 1)),
    ).toEqual([])
    const [reply] = await db
      .select()
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.position, 5)))
    expect(reply.kind).toBe('ai_reply')
    expect(reply.metadata).not.toHaveProperty('leadId')
    const [action] = await db.select().from(storyEntries).where(eq(storyEntries.id, 'e_u2'))
    expect(action.metadata?.leadId).toBe(VORNE)
  })

  // The failed pass's retry: rewording the user action dates its prose past the delete, and the fact
  // on it outlives the reply the regenerate discards.
  it('restores a pair deleted after the reply over the one a pass added again from the action', async () => {
    const VORNE = 'char_00000000-0000-4000-8000-000000000003'
    const MIRA = 'char_00000000-0000-4000-8000-000000000002'
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    await db.insert(entities).values(
      [MIRA, VORNE].map(
        (id): NewEntity => ({
          id,
          branchId: 'b1',
          kind: 'character',
          name: id,
          status: 'active',
          injectionMode: 'auto',
          state: emptyEntityState('character'),
          createdAt: 1,
          updatedAt: 1,
        }),
      ),
    )
    entitiesStore.hydrate('b1', (await db.select().from(entities)) as never)
    const land = async (action: PipelineAction, actionId: string, entryId?: string) =>
      expect(
        (await applyDeltaAction({ action, actionId, branchId: 'b1', entryId }, ctx)).status,
      ).toBe('ok')
    const pair = { branchId: 'b1', subjectId: MIRA, objectId: VORNE }
    // Outside the log, as the wizard writes it: the regenerate's sweep would take a World edit.
    await db.insert(characterRelationships).values({
      id: 'rel_first',
      branchId: 'b1',
      aId: MIRA,
      bId: VORNE,
      kind: 'ally',
      inverseKind: 'wary',
      createdAt: 1,
      updatedAt: 1,
    })
    const [first] = await db.select().from(characterRelationships)
    await land(
      {
        kind: 'deleteCharacterRelationship',
        source: 'user_edit',
        payload: { branchId: 'b1', id: first.id },
      },
      'act_delete',
    )
    expect(await updateStoryEntryContent('b1', 'e_u2', 'I run across the bridge.', ctx)).toEqual({
      status: 'ok',
    })
    await land(
      {
        kind: 'upsertCharacterRelationship',
        source: 'periodic_classifier',
        payload: { ...pair, kind: 'sworn ally', proseEntryId: 'e_u2' },
      },
      'act_pass',
      'e_u2',
    )

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(await db.select().from(characterRelationships)).toEqual([first])
  })

  it('older reply: deeper cascade through the same sweep, regenerating from that action', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r1', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')

    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => r.id)).toEqual(['e_opening', 'e_u1', rows[2].id])
    expect(rows[2].kind).toBe('ai_reply')
    expect(rows[2].content).toBe('A new take.')
    expect(await ctx.db.select().from(happenings)).toEqual([])
    // Clamped to position(e_r1) - 1, one turn deeper than the terminal case.
    expect(await watermark(ctx)).toBe(2)
  })

  it('mid-stream failure: follow-up sweep unwinds the standing user action (M2 contract)', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('failed')
    expect(regen.userActionContent).toBe('I cross the bridge.')
    // The unwind landed, so the text is safe to offer as a retryable submission.
    expect(regen.converged).toBe(true)

    // No orphan placeholder, no stranded user action: log at the fully unwound
    // state — turn 1 intact, its catch-up fact spared.
    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => r.id)).toEqual(['e_opening', 'e_u1', 'e_r1'])
    const facts = await ctx.db.select().from(happenings)
    expect(facts.map((f) => f.id)).toEqual(['h_a'])
    // First sweep clamps to 4 (pos(e_r2)-1); follow-up clamps to 3 (pos(e_u2)-1).
    expect(await watermark(ctx)).toBe(3)
  })

  // principles.md → Composer mode: a regenerate starts a turn, so it refuses too, destroying nothing.
  it('refuses on a branch that needs a lead and has none, before its sweep', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1', { lead: false })
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    const entriesBefore = await db
      .select()
      .from(storyEntries)
      .where(eq(storyEntries.branchId, 'b1'))
    const deltasBefore = await db.select().from(deltas).where(eq(deltas.branchId, 'b1'))

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({ status: 'rejected', code: 'lead-missing', reason: expect.any(String) })
    expect(await db.select().from(storyEntries).where(eq(storyEntries.branchId, 'b1'))).toEqual(
      entriesBefore,
    )
    expect(await db.select().from(deltas).where(eq(deltas.branchId, 'b1'))).toEqual(deltasBefore)
    expect((await db.select().from(happenings)).map((h) => h.id).sort()).toEqual(['h_a', 'h_b'])
    expect(await watermark(ctx)).toBe(5)
    expect(undoRedoStore.hasRedo('b1')).toBe(true)
    expect(await db.select().from(pipelineRuns)).toEqual([])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
  })

  // The lead is judged before the sweep, on the branch as it stands: a lead set after the reply
  // passes the check, the sweep reverses it with the reply, and the reply regenerates without one.
  it('judges the lead before its sweep: a lead set after the reply is swept and the run goes leadless', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1', { lead: false })
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const worldEdit = async (action: PipelineAction, actionId: string) => {
      const result = await applyDeltaAction(
        { action, actionId, branchId: 'b1', entryId: null },
        ctx,
      )
      if (result.status !== 'ok') throw new Error(`${actionId}: ${JSON.stringify(result)}`)
    }
    await worldEdit(
      {
        kind: 'createEntity',
        source: 'user_edit',
        payload: {
          entry: {
            id: 'char_kael',
            branchId: 'b1',
            kind: 'character',
            name: 'Kael',
            status: 'active',
            injectionMode: 'auto',
            createdAt: 7,
            updatedAt: 7,
          },
        },
      },
      'act_world_kael',
    )
    await worldEdit(
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: { branchId: 'b1', id: 'char_kael', patch: { isLead: 1 } },
      },
      'act_world_lead',
    )

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(await db.select().from(entities).where(eq(entities.id, 'char_kael'))).toEqual([])
    const reply = branchEntries('b1').sort((a, b) => a.position - b.position)[4]
    expect(reply?.content).toBe('A new take.')
    expect(reply?.metadata?.leadId).toBeUndefined()
  })

  it('waits for a lead set still writing before judging the lead, refusing nothing for it', async () => {
    const MIRA = 'char_00000000-0000-4000-8000-000000000002'
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await db.update(stories).set({ status: 'active' }).where(eq(stories.id, 's1'))
    await openStory(db, 's1', 'b1', { lead: false })
    await db.insert(entities).values({
      id: MIRA,
      branchId: 'b1',
      kind: 'character',
      name: 'Mira',
      status: 'active',
      injectionMode: 'auto',
      state: emptyEntityState('character'),
      isLead: 0,
      createdAt: 1,
      updatedAt: 1,
    })
    entitiesStore.hydrate('b1', (await db.select().from(entities)) as never)
    await hydrateAppSettings(async () => WORKING_CONFIG)

    // The set passed its gate before the regenerate and its transaction hasn't opened; the test
    // opens it once the regenerate is blocked on the settle, the only thing holding its lead read.
    let dispatched!: () => void
    const hasDispatched = new Promise<void>((resolve) => {
      dispatched = resolve
    })
    let release!: () => void
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    // A failed or timed-out test still frees the gated write, or its row lock outlives the test.
    onTestFinished(() => {
      settleProbe.onEnter = null
      release()
    })
    const setCtx: typeof ctx = {
      ...ctx,
      runInTransaction: async (fn) => {
        dispatched()
        await released
        return ctx.runInTransaction(fn)
      },
    }
    let written = false
    const setting = setBranchLead('b1', MIRA, setCtx).then((result) => {
      written = true
      return result
    })
    await hasDispatched
    let atSettle = false
    const reachedSettle = new Promise<void>((resolve) => {
      settleProbe.onEnter = () => {
        atSettle = true
        resolve()
      }
    })

    const regenerating = regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })
    // Raced with the regenerate so a dropped settle fails the assertions below instead of hanging.
    await Promise.race([reachedSettle, regenerating])
    expect(atSettle).toBe(true)
    expect(written).toBe(false)
    release()

    expect(await setting).toEqual({ status: 'ok' })
    const regen = await regenerating
    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
  })

  it('cancel mid-regen: aborted outcome also unwinds the standing user action', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    let callStarted!: () => void
    const started = new Promise<void>((r) => {
      callStarted = r
    })
    // The composer's Send -> Cancel as it actually lands: the provider request
    // hangs until the run's own signal aborts it. createFetchWithCapture folds
    // init into a Request before delegating, so any stub here reads the signal
    // off the request and never off an init bag.
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const signal = new Request(input, init).signal
        return new Promise<Response>((_resolve, reject) => {
          const fail = () => reject(new DOMException('Aborted', 'AbortError'))
          if (signal.aborted) return fail()
          signal.addEventListener('abort', fail, { once: true })
          callStarted()
        })
      }) as unknown as typeof fetch,
    )

    const regen = regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })
    await started
    await awaitRunTerminal(PER_TURN_KIND, 'b1', 'cancel')
    const settled = await regen

    expect(settled.status).toBe('ran')
    if (settled.status !== 'ran') return
    expect(expectRan(settled.result).outcome).toBe('aborted')
    expect(settled.userActionContent).toBe('I cross the bridge.')
    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => r.id)).toEqual(['e_opening', 'e_u1', 'e_r1'])
  })

  // principles.md → Edit restrictions during in-flight generation: head reversal interrupts a pass.
  it('interrupts a pass in flight, reversing its write and deferring it before the sweep', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const pass = registerStandInPass({ anchorEntryId: 'e_r1' })
    const order: string[] = []
    pipelineEventBus.subscribe('run_deferred', (event) => order.push(`deferred ${event.kind}`))
    const start = startPipeline(PERIODIC_CLASSIFIER_KIND, ctx)
    const held = await pass.nextHeld()

    const regen = await withSweepHook(
      () => order.push(runningPass('b1') ? 'swept beside the pass' : 'swept'),
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(order).toEqual([`deferred ${PERIODIC_CLASSIFIER_KIND}`, 'swept'])
    expect(await start.origin).toMatchObject({ outcome: 'aborted', actionId: held.actionId })
    // The pass's happening anchors to the surviving turn, so only the abort can have removed it.
    expect((await ctx.db.select().from(happenings)).map((f) => f.id)).toEqual(['h_a'])
    expect(generationStore.getTxState().deferred.get('b1')).toEqual({ pass: true })
    const [marker] = await ctx.db
      .select()
      .from(pipelineRuns)
      .where(eq(pipelineRuns.actionId, held.actionId))
    expect(marker?.outcome).toBe('aborted')
  })

  it('refuses while a suggestion refresh runs beside the pass, interrupting nothing', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const pass = registerStandInPass({ anchorEntryId: 'e_r1' })
    const start = startPipeline(PERIODIC_CLASSIFIER_KIND, ctx)
    const held = await pass.nextHeld()
    registerStoreOnlyRun(SUGGESTION_REFRESH_KIND, 'b1')

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({
      status: 'rejected',
      code: 'generation-in-flight',
      reason: 'generation in flight',
    })
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect(runningPass('b1')?.actionId).toBe(held.actionId)
    expect(generationStore.getTxState().deferred.size).toBe(0)
    held.finish('completed')
    expect(await start.origin).toMatchObject({ outcome: 'completed' })
  })

  // A reversal opened during the two reads would throw this one out of its bracket as re-entry.
  it('re-checks the gate past its reads, refusing a run that rose during them', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    // The target read is regenerate's first select: the gate rises after its first check.
    const gate = vi.spyOn(generationStore, 'isHeadReversalBlocked')
    const select = ctx.db.select.bind(ctx.db)
    const spy = vi.spyOn(ctx.db, 'select').mockImplementationOnce(((
      ...args: Parameters<typeof select>
    ) => {
      registerStoreOnlyRun(PER_TURN_KIND, 'b1')
      return select(...args)
    }) as unknown as typeof ctx.db.select)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })
    spy.mockRestore()
    const gateResults = gate.mock.results.map((r) => r.value)
    gate.mockRestore()

    expect(gateResults).toEqual([false, true])
    expect(regen).toEqual({
      status: 'rejected',
      code: 'generation-in-flight',
      reason: 'generation in flight',
    })
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect((await ctx.db.select().from(happenings)).map((f) => f.id)).toEqual(['h_a', 'h_b'])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
  })

  // generation-pipeline.md → Recovery-failure policy: a branch holding an unfinished pass takes no turns.
  it('refuses a branch held running before it sweeps, starting no run and writing nothing', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    await db
      .update(branches)
      .set({ classifierStatus: { ...idleStatus(), state: 'running' } })
      .where(eq(branches.id, 'b1'))
    const swept = vi.fn()

    const regen = await withSweepHook(swept, () =>
      regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, { expectedCounts: undefined }),
    )

    expect(regen).toEqual({
      status: 'rejected',
      code: CLASSIFIER_HELD,
      reason: 'classifier held',
    })
    expect(swept).not.toHaveBeenCalled()
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect((await ctx.db.select().from(happenings)).map((f) => f.id)).toEqual(['h_a', 'h_b'])
    expect(await ctx.db.select().from(pipelineRuns)).toEqual([])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
  })

  // The early check saw a live pass; the interrupt's uncommitted reversal is what holds the branch.
  it('refuses a branch its interrupt leaves held, sweeping nothing and starting no turn', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const pass = registerStandInPass({ anchorEntryId: 'e_r1', statusLifecycle: true })
    failReversalsOf(pass)
    const start = startPipeline(PERIODIC_CLASSIFIER_KIND, ctx)
    const held = await pass.nextHeld()
    const swept = vi.fn()

    const regen = await withSweepHook(swept, () =>
      regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, { expectedCounts: undefined }),
    )

    expect(await start.origin).toMatchObject({ outcome: 'failed', actionId: held.actionId })
    expect(await isClassifierHeld('b1', ctx)).toBe(true)
    expect(regen).toEqual({
      status: 'rejected',
      code: CLASSIFIER_HELD,
      reason: 'classifier held',
    })
    expect(swept).not.toHaveBeenCalled()
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    const replies = await ctx.db
      .select({ id: storyEntries.id })
      .from(storyEntries)
      .where(eq(storyEntries.kind, 'ai_reply'))
    expect(replies.map((r) => r.id).sort()).toEqual(['e_r1', 'e_r2'])
    expect(
      await ctx.db.select().from(pipelineRuns).where(eq(pipelineRuns.kind, PER_TURN_KIND)),
    ).toEqual([])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
  })

  // A user_action target is refused by a later check, so reaching it proves the live pass wasn't held.
  it('does not treat a branch whose pass is live as held', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const pass = registerStandInPass({ anchorEntryId: 'e_r1' })
    const start = startPipeline(PERIODIC_CLASSIFIER_KIND, ctx)
    const held = await pass.nextHeld()
    await db
      .update(branches)
      .set({ classifierStatus: { ...idleStatus(), state: 'running' } })
      .where(eq(branches.id, 'b1'))
    const swept = vi.fn()

    const regen = await withSweepHook(swept, () =>
      regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_u2', ctx, { expectedCounts: undefined }),
    )

    expect(regen).toMatchObject({ status: 'rejected', code: 'not-an-ai-reply' })
    expect(swept).not.toHaveBeenCalled()
    expect(branchEntries('b1').map((e) => e.id)).toEqual([
      'e_opening',
      'e_u1',
      'e_r1',
      'e_u2',
      'e_r2',
    ])
    expect((await ctx.db.select().from(happenings)).map((f) => f.id)).toEqual([
      'h_a',
      'h_b',
      `hap_${held.actionId}`,
    ])
    expect(runningPass('b1')?.actionId).toBe(held.actionId)
    expect(generationStore.getTxState().runs.size).toBe(1)
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
    held.finish('completed')
    expect(await start.origin).toMatchObject({ outcome: 'completed' })
  })

  it('rejects a non-AI target without destroying anything', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_u2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({
      status: 'rejected',
      code: 'not-an-ai-reply',
      reason: 'target is not an AI reply',
    })
    expect(branchEntries('b1')).toHaveLength(5)
  })

  it('refuses while a hard-gate run holds the edit gate, before any reversal', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    generationStore.setReversalInProgress(true)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    generationStore.setReversalInProgress(false)
    expect(regen).toEqual({
      status: 'rejected',
      code: 'generation-in-flight',
      reason: 'generation in flight',
    })
    // The reply and its classifier fact both survive an in-flight refusal.
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect((await ctx.db.select().from(happenings)).map((f) => f.id)).toEqual(['h_a', 'h_b'])
  })

  // generation-pipeline.md → Gate derivation as a selector: the sweep's barrier drops before the
  // run registers, and a reversal opened in that gap would refuse the user's next Send.
  it('keeps the edit gate up from its admission until its run registers', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const seen: { reversal: boolean; blocked: boolean }[] = []
    let registered = false
    const unsubscribe = generationStore.subscribe(() => {
      const tx = generationStore.getTxState()
      registered ||= [...tx.runs.values()].some((r) => r.kind === PER_TURN_KIND)
      if (!registered)
        seen.push({ reversal: tx.reversalInProgress, blocked: generationStore.isUserEditBlocked() })
    })
    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })
    unsubscribe()

    expect(regen.status).toBe('ran')
    expect(registered).toBe(true)
    // Marked, barrier up, barrier down: the last is the gap before the run registers.
    expect(seen).toEqual([
      { reversal: false, blocked: true },
      { reversal: true, blocked: true },
      { reversal: false, blocked: true },
    ])
  })

  // The sweep destroys everything from the target forward, so a misresolved
  // origin unwinds the wrong entry and hands the host the wrong Retry text.
  it('resolves the origin past a system entry rather than treating it as the action', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    // A system entry wedged between the action and its reply: the origin lookup
    // must skip it, not stop on it.
    await ctx.db.insert(storyEntries).values(ENTRY('e_sys', 4.5, 'system', 'a prior failure'))
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(regen.userActionContent).toBe('I cross the bridge.')
  })

  it('rejects when the reply has no originating user action', async () => {
    const { ctx, db } = await makeHarness()
    // opening then a reply with no action between them.
    const rows = [
      ENTRY('e_opening', 1, 'opening', 'once upon a time'),
      ENTRY('e_orphan', 2, 'ai_reply', 'The horse drinks.'),
    ]
    for (const row of rows) await ctx.db.insert(storyEntries).values(row)
    await ctx.db
      .insert(deltas)
      .values([DELTA('d_orphan', 'act_t1', 'story_entries', 'e_orphan', null, 'ai_classifier', 1)])
    entriesStore.hydrate('b1', rows)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_orphan', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({
      status: 'rejected',
      code: 'no-origin',
      reason: 'no originating user action',
    })
    expect(entriesStore.getById('b1', 'e_orphan')).toBeDefined()
  })

  // Without the per-branch queue the two dispatches interleave their
  // MAX(position) reads and the sweep runs against a half-written turn.
  it('serializes against a concurrent submit rather than interleaving', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)

    const submitted = submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I ford the river.', composerMode: 'free' },
      ctx,
    )
    const regenerated = regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })
    await Promise.all([submitted, regenerated])

    const rows = (await ctx.db.select().from(storyEntries)).sort((a, b) => a.position - b.position)
    // Whichever order they ran in, positions stay unique and every reply still
    // sits directly on a user_action — the invariant a shared MAX read breaks.
    expect(new Set(rows.map((r) => r.position)).size).toBe(rows.length)
    rows.forEach((row, i) => {
      if (row.kind === 'ai_reply') expect(rows[i - 1]?.kind).toBe('user_action')
    })
  })

  it('refuses while a swap is pending, before any reversal', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const open = currentStoryStore.getCurrentStory()
    if (open == null) throw new Error('story not open')
    currentStoryStore.set({
      ...open,
      settings: { ...open.settings, embedding_swap_target: 'bge-m3' },
    })

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({ status: 'rejected', code: 'embedder-swap', reason: 'embedder-swap' })
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
  })

  it("clears its branch's redo stack, leaving another branch's (a regenerate is a new unrelated action)", async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b2'))
    expect(undoRedoStore.hasRedo('b1')).toBe(true)

    await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(undoRedoStore.hasRedo('b1')).toBe(false)
    expect(undoRedoStore.hasRedo('b2')).toBe(true)
  })

  it.each([
    {
      name: 'clears redo when the initial sweep committed',
      committed: true,
      expectedHasRedo: false,
    },
    {
      name: 'preserves redo when the initial sweep did not commit',
      committed: false,
      expectedHasRedo: true,
    },
  ] as const)('$name', async ({ committed, expectedHasRedo }) => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b2'))

    const regen = withSweepHook(
      () => {
        throw new DeltaReplayError('Initial sweep failed', {
          cause: new Error('store sync failed'),
          actionId: 'act_t2',
          stage: committed ? 'store-sync' : 'transaction',
        })
      },
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )

    await expect(regen).rejects.toBeInstanceOf(DeltaReplayError)
    expect(undoRedoStore.hasRedo('b1')).toBe(expectedHasRedo)
    expect(undoRedoStore.hasRedo('b2')).toBe(true)
    // A thrown regenerate leaves no mark to hold the gate up and stall every pass.
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
    expect(generationStore.isUserEditBlocked()).toBe(false)
  })

  // Where clearing eagerly earns its keep: a failed run writes no delta, so
  // applyDeltaAction's choke-point clear never fires — yet the sweep has already
  // pruned the rows a stale redo snapshot would try to re-apply.
  it('clears the redo stack even when the regenerate fails', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('failed')
    expect(undoRedoStore.hasRedo('b1')).toBe(false)
  })

  it('CTRL-Z after a completed regenerate undoes the new take, keeping the user action', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    const undo = await undoLastAction('b1', ctx)

    expect(undo.status).toBe('ok')
    const rows = branchEntries('b1').sort((a, b) => a.position - b.position)
    expect(rows.map((r) => r.id)).toEqual(['e_opening', 'e_u1', 'e_r1', 'e_u2'])
  })

  // d_u2 — the surviving user_action's create delta — appears only in the
  // FOLLOW-UP sweep's row set; the first sweep never reaches back past the reply.
  const isFollowUpSweep = (rows: readonly { id: string }[]) => rows.some((r) => r.id === 'd_u2')

  async function regenerateWithFailingUnwind(error: Error) {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    const attempted: boolean[] = []
    const regen = withSweepHook(
      (rows) => {
        attempted.push(isFollowUpSweep(rows))
        if (isFollowUpSweep(rows)) throw error
      },
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )
    return { attempted, regen }
  }

  it('keeps the run result and the user text when the follow-up unwind fails', async () => {
    const warn = vi.spyOn(logger, 'warn')
    const { attempted, regen } = await regenerateWithFailingUnwind(
      new DeltaReplayError('Reverse-and-prune failed', {
        cause: new Error('database is locked'),
        actionId: 'act_t2',
        stage: 'transaction',
      }),
    )

    const settled = await regen

    // Attempted and thrown, not skipped — the assertions below would also hold
    // if no follow-up sweep had run at all.
    expect(attempted).toEqual([false, true])
    expect(settled.status).toBe('ran')
    if (settled.status !== 'ran') return
    expect(expectRan(settled.result).outcome).toBe('failed')
    // The two halves the host needs for Retry / draft-restore survive an unwind
    // that could not land — and the un-unwound user_action is still standing.
    expect(settled.userActionContent).toBe('I cross the bridge.')
    expect(entriesStore.getById('b1', 'e_u2')).toBeDefined()
    // The flag the host reads to refuse Retry: offering this text while the
    // action still stands would insert a second identical user_action.
    expect(settled.converged).toBe(false)
    expect(warn).toHaveBeenCalledWith('action_layer.regenerate_follow_up_sweep_failed', {
      branchId: 'b1',
      entryId: 'e_u2',
      committed: false,
      error: 'database is locked',
    })
  })

  it('reports no convergence when the follow-up sweep is refused', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    // Drop the user_action's create delta during the first sweep, which never
    // touches it: the follow-up then resolves no rollback window and is refused
    // outright, reversing nothing — the arm that leaves the action standing
    // without ever raising a DeltaReplayError.
    const regen = await withSweepHook(
      (rows) => {
        if (!isFollowUpSweep(rows))
          void ctx.db.delete(deltas).where(eq(deltas.targetId, 'e_u2')).run()
      },
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(regen.converged).toBe(false)
    // The refusal reversed nothing, so the action really is still there.
    expect(branchEntries('b1').map((r) => r.id)).toContain('e_u2')
  })

  it('reports convergence when the failed unwind had already committed', async () => {
    // committed means the reversal landed and only the store sync threw, so the
    // user_action is gone. The hook throws ahead of the sweep, so the harness DB
    // cannot show that — `converged` tracking `committed` is what is pinned here.
    const { regen } = await regenerateWithFailingUnwind(
      new DeltaReplayError('Post-commit patch sync failed', {
        cause: new Error('patcher exploded'),
        actionId: 'act_t2',
        stage: 'store-sync',
      }),
    )

    const settled = await regen

    expect(settled.status).toBe('ran')
    if (settled.status !== 'ran') return
    expect(settled.converged).toBe(true)
  })

  it('propagates a non-DeltaReplayError thrown by the follow-up unwind', async () => {
    const { attempted, regen } = await regenerateWithFailingUnwind(
      new Error('unknown target_table lore'),
    )

    await expect(regen).rejects.toThrow('unknown target_table lore')
    expect(attempted).toEqual([false, true])
  })
  it('reports sweep-refused when the closure refuses the sweep, destroying nothing', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    // Only a writer outside the log makes this row (generation-pipeline.md → Reverse-replay).
    await ctx.db
      .insert(happeningInvolvements)
      .values({ id: 'hinv_raw', branchId: 'b1', happeningId: 'h_b', entityId: 'char_k' })
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    const before = await ctx.db.select().from(deltas)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen).toEqual({
      status: 'rejected',
      code: 'sweep-refused',
      reason: expect.stringContaining('no-create'),
    })
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect(await ctx.db.select().from(deltas)).toEqual(before)
    expect(undoRedoStore.hasRedo('b1')).toBe(true)
  })

  it('reports sweep-refused when the reversal refuses at commit', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    const before = await ctx.db.select().from(deltas)
    const error = vi.spyOn(logger, 'error')

    const regen = await withSweepHook(
      () => {
        throw new ReversalIntegrityError(
          'write-back',
          'happenings:h_b is named by delta d_x',
          'act_t2',
        )
      },
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )

    expect(regen).toEqual({
      status: 'rejected',
      code: 'sweep-refused',
      reason: expect.stringContaining('write-back'),
    })
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect(await ctx.db.select().from(deltas)).toEqual(before)
    expect(undoRedoStore.hasRedo('b1')).toBe(true)
    expect(error).toHaveBeenCalledWith(
      'action_layer.reversal_refused',
      expect.objectContaining({ branchId: 'b1', refusal: 'write-back' }),
    )
    error.mockRestore()
  })

  // Built like reverse-replay-user-writes.test.ts's rollback of a re-owned create: the sweep
  // leaves the pair absent and prunes its create below the window, as CTRL-Z would refuse to.
  it("prunes a swept pair's re-owned create below the window", async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const apply = async (action: PipelineAction, actionId: string, entryId?: string) => {
      const result = await applyDeltaAction({ action, actionId, branchId: 'b1', entryId }, ctx)
      if (result.status !== 'ok') throw new Error(`${actionId}: ${JSON.stringify(result)}`)
    }
    const character = (id: string, name: string) => ({
      id,
      branchId: 'b1',
      kind: 'character' as const,
      name,
      status: 'active' as const,
      injectionMode: 'auto' as const,
      createdAt: 1,
      updatedAt: 1,
    })
    const pair = { branchId: 'b1', subjectId: 'char_kael', objectId: 'char_mira' }
    const turnEntry = (id: string, position: number, kind: 'user_action' | 'ai_reply') =>
      ({
        kind: 'createStoryEntry',
        source: 'user_edit',
        payload: { entry: ENTRY(id, position, kind, `${id} prose`) },
      }) as PipelineAction
    await db.insert(storyEntries).values(ENTRY('e_opening', 1, 'opening', 'once upon a time'))
    await db.insert(entities).values(character('char_mira', 'Mira'))
    await apply(
      {
        kind: 'createEntity',
        source: 'user_edit',
        payload: { entry: character('char_kael', 'Kael') },
      },
      'act_0',
    )
    await apply(turnEntry('e_u1', 2, 'user_action'), 'act_e1')
    await apply(
      {
        kind: 'upsertCharacterRelationship',
        source: 'periodic_classifier',
        payload: { ...pair, kind: 'ally', proseEntryId: 'e_u1' },
      },
      'act_c',
      'e_u1',
    )
    await apply(turnEntry('e_r1', 3, 'ai_reply'), 'act_e2')
    await apply(
      {
        kind: 'upsertCharacterRelationship',
        source: 'user_edit',
        payload: { ...pair, kind: 'ally', inverseKind: 'wary' },
      },
      'act_u',
    )
    entriesStore.hydrate('b1', await db.select().from(storyEntries))
    expect(await updateStoryEntryContent('b1', 'e_u1', 'rewritten', ctx)).toEqual({
      status: 'ok',
    })
    const pairDeltas = () =>
      db.select().from(deltas).where(eq(deltas.targetTable, 'character_relationships'))
    expect(await pairDeltas()).toEqual([
      expect.objectContaining({ op: 'create', actionId: 'act_u' }),
      expect.objectContaining({ op: 'update', actionId: 'act_u' }),
    ])

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r1', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    expect(await db.select().from(characterRelationships)).toEqual([])
    expect(await pairDeltas()).toEqual([])
  })

  it('keeps a place whose parent only the regenerated turn anchors, unplaced', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const createPlace = async (id: string, parent: string | null, entryId: string) => {
      const entry = {
        id,
        branchId: 'b1',
        kind: 'location' as const,
        name: id,
        status: 'active' as const,
        injectionMode: 'auto' as const,
        state: { parent_location_id: parent },
        createdAt: 7,
        updatedAt: 7,
      }
      const action: PipelineAction = {
        kind: 'createEntity',
        source: 'periodic_classifier',
        payload: { entry },
      }
      const result = await applyDeltaAction(
        { action, actionId: 'act_places', branchId: 'b1', entryId },
        ctx,
      )
      expect(result.status).toBe('ok')
    }
    await createPlace('loc_varn', null, 'e_r2')
    await createPlace('loc_docks', 'loc_varn', 'e_r1')

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: undefined,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    const places = await db
      .select({ id: entities.id, state: entities.state })
      .from(entities)
      .where(eq(entities.kind, 'location'))
    const unplaced = { parent_location_id: null, unplaced: true }
    expect(places).toEqual([{ id: 'loc_docks', state: unplaced }])
    expect(entitiesStore.getById('b1', 'loc_docks')?.state).toEqual(unplaced)
    expect(entitiesStore.getById('b1', 'loc_varn')).toBeUndefined()
  })

  async function shownCounts(
    ctx: Awaited<ReturnType<typeof makeHarness>>['ctx'],
    targetId: string,
  ): Promise<RollbackCounts> {
    const counts = await getRollbackCounts('b1', targetId, ctx)
    if ('status' in counts) throw new Error(`preview refused: ${counts.reason}`)
    return counts
  }

  // rollback-confirm.md → Counts: the confirm consents to what it showed, not to a later commit.
  it('refuses with the fresh counts when a pass committed since the confirm opened', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const shown = await shownCounts(ctx, 'e_r2')
    expect(shown).toEqual({
      entries: 1,
      chapters: 0,
      worldStateChanges: 1,
      closeWrites: 0,
      reopenedChapter: null,
      removedChapters: [],
    })
    const late: PipelineAction = {
      kind: 'createHappening',
      source: 'periodic_classifier',
      payload: {
        entry: { id: 'h_late', branchId: 'b1', title: 'Late', createdAt: 7, updatedAt: 7 },
      },
    }
    expect(
      (
        await applyDeltaAction(
          { action: late, actionId: 'act_late', branchId: 'b1', entryId: 'e_r2' },
          ctx,
        )
      ).status,
    ).toBe('ok')
    undoRedoStore.pushRedoGroup(__redoGroupForTest('b1'))
    const before = await ctx.db.select().from(deltas)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })

    expect(regen).toEqual({
      status: 'rejected',
      code: 'counts-changed',
      reason: expect.any(String),
      counts: {
        entries: 1,
        chapters: 0,
        worldStateChanges: 2,
        closeWrites: 0,
        reopenedChapter: null,
        removedChapters: [],
      },
    })
    expect(await ctx.db.select().from(deltas)).toEqual(before)
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect(undoRedoStore.hasRedo('b1')).toBe(true)
    expect(await ctx.db.select().from(pipelineRuns)).toEqual([])
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
    expect(generationStore.isUserEditBlocked()).toBe(false)
  })

  it('regenerates when the confirmed counts still hold', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const shown = await shownCounts(ctx, 'e_r2')

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
  })

  // The interrupt reverses the pass's write, so the set the sweep reverses is the one confirmed.
  it('regenerates when the interrupt reverses the only change since the confirm', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const shown = await shownCounts(ctx, 'e_r2')
    const pass = registerStandInPass({ anchorEntryId: 'e_r2' })
    const start = startPipeline(PERIODIC_CLASSIFIER_KIND, ctx)
    const held = await pass.nextHeld()
    const swept = await resolveSweep('b1', 'e_r2', ctx)
    if ('status' in swept) throw new Error(`sweep refused: ${swept.reason}`)
    expect(swept.set.rows.map((d) => d.actionId)).toContain(held.actionId)
    // The running pass's write counts nowhere: confirming interrupts it, so no sweep takes it.
    expect(await shownCounts(ctx, 'e_r2')).toEqual(shown)

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(await start.origin).toMatchObject({ outcome: 'aborted' })
  })

  // The user consented to the regenerate, not the unwind, so the follow-up sweep takes no counts.
  it('unwinds a failed regenerate given confirmed counts', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const shown = await shownCounts(ctx, 'e_r2')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('failed')
    expect(regen.converged).toBe(true)
    expect(entriesStore.getById('b1', 'e_u2')).toBeUndefined()
  })

  // The counts a ↻ tap reads beside a running close leave its rows out (rollback-confirm.md →
  // Counts), so the interrupt's reversal of them can't refuse the sweep.
  it('sweeps under a running close on the counts read beside it', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const close = registerStandInClose()
    // Ends the close on the newest reply, so its row and stamps sit in that reply's window.
    generationStore.setPendingClose('b1', { endEntryId: 'e_r2' })
    const closing = startPipeline(CHAPTER_CLOSE_KIND, ctx)
    await close.nextHeld()
    expect(await db.select().from(chapters)).toHaveLength(1)

    const shown = await shownCounts(ctx, 'e_r2')
    expect(shown).toEqual({
      entries: 1,
      chapters: 0,
      worldStateChanges: 1,
      closeWrites: 0,
      reopenedChapter: null,
      removedChapters: [],
    })

    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    expect(await closing.origin).toMatchObject({ outcome: 'aborted' })
    expect(await db.select().from(chapters)).toEqual([])
  })

  // A one-phase run whose phase returned commits whatever the abort (orchestrator commitRun), so
  // the interrupt can't reverse this close: the set the sweep resolves gains it.
  it('refuses with the fresh counts when a close commits as the interrupt lands', async () => {
    const { ctx, db } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    await openStory(db, 's1', 'b1')
    await hydrateAppSettings(async () => WORKING_CONFIG)
    const close = registerStandInClose()
    generationStore.setPendingClose('b1', { endEntryId: 'e_r2' })
    const closing = startPipeline(CHAPTER_CLOSE_KIND, ctx)
    const held = await close.nextHeld()
    // What the tap read: one entry and no close, so it fired with no confirm.
    const shown = await shownCounts(ctx, 'e_r2')
    expect(shown).toMatchObject({ entries: 1, chapters: 0, closeWrites: 0 })

    // Finished as the bracket opens, so the interrupt still finds the close and aborts it.
    let closeAtBracket: RunState | null | undefined
    const off = generationStore.subscribe(() => {
      const tx = generationStore.getTxState()
      if (closeAtBracket !== undefined || !tx.reversalInProgress) return
      closeAtBracket = [...tx.runs.values()].find((r) => r.actionId === held.actionId) ?? null
      held.finish('completed')
    })
    const regen = await regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
      expectedCounts: shown,
    })
    off()

    expect(closeAtBracket?.actionId).toBe(held.actionId)
    expect(closeAtBracket?.abortController.signal.aborted).toBe(true)
    expect(regen).toEqual({
      status: 'rejected',
      code: 'counts-changed',
      reason: expect.any(String),
      // The chapter row and its five stamps; it starts at the opening, below the target.
      counts: {
        entries: 1,
        chapters: 1,
        worldStateChanges: 1,
        closeWrites: 6,
        reopenedChapter: 1,
        removedChapters: [],
      },
    })
    expect(await closing.origin).toMatchObject({ outcome: 'completed' })
    expect(await db.select().from(chapters)).toHaveLength(1)
    expect(entriesStore.getById('b1', 'e_r2')).toBeDefined()
    expect(generationStore.getTxState().pendingTurns.size).toBe(0)
    expect(generationStore.isUserEditBlocked()).toBe(false)
  })
})

describe('regenerateTurn during a re-run (AC 23)', () => {
  beforeEach(() => {
    resetSingletons()
  })
  afterEach(() => {
    sweepHook.onSweep = null
    resetSingletons()
  })

  it("holds a regenerate of the chapter's end reply, sweeping and interrupting nothing", async () => {
    const { ctx } = await makeHarness()
    await seedTwoTurnsWithCatchUp(ctx)
    // A manual close on the latest reply stamped every entry through it.
    await ctx.db
      .update(storyEntries)
      .set({ chapterId: 'chap_1' })
      .where(eq(storyEntries.branchId, 'b1'))
    const rerun = registerStoreOnlyRun(CHAPTER_CLOSE_KIND, 'b1', 'rerun')
    const log = await ctx.db.select().from(deltas)
    const swept: string[] = []

    const regen = await withSweepHook(
      (rows) => {
        swept.push(...rows.map((row) => row.id))
      },
      () =>
        regenerateTurn({ storyId: 's1', branchId: 'b1' }, 'e_r2', ctx, {
          expectedCounts: undefined,
        }),
    )

    expect(regen).toEqual({
      status: 'rejected',
      code: 'generation-in-flight',
      reason: 'generation in flight',
    })
    expect(swept).toEqual([])
    expect(rerun.abortController.signal.aborted).toBe(false)
    expect(await ctx.db.select().from(deltas)).toEqual(log)
  })
})
