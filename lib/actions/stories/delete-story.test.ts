import { eq, getTableColumns, getTableName } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CHAPTER_CLOSE_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
  dbSchema,
  deltas,
  entities,
  entryAssets,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  lore,
  pipelineRuns,
  probeCaptures,
  reversalJournals,
  sourceHash,
  STORY_SETTINGS_DEFAULTS,
  stories,
  storyEntries,
  threads,
  translations,
  deleteBranchVecOps,
  ensureVecTablesSql,
  isVecFamilyTable,
  vaultCalendars,
  type RerunJournal,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { plantVec } from '@/lib/db/__tests__/vec-fixtures'
import { refreshEmbeddingStatus } from '@/lib/embedder-swap'
import { runExclusive } from '@/lib/embedder-swap/app-deps'
import {
  __resetCaptureChanges,
  __resetCaptureMode,
  __setFailedCaptureWrites,
  failedCaptureWrites,
  isDeepRequested,
  setDeepRequested,
} from '@/lib/probe'
import {
  embedderSwapStore,
  embeddingStatusStore,
  generationStore,
  rehydrateStories,
  storiesStore,
  undoRedoStore,
  type DeferredWorkKind,
  type RunSlot,
} from '@/lib/stores'

import { BRANCH_SCOPED, deleteStory } from './delete-story'
import { __redoGroupForTest } from '../delta/redo'

const emptyJournal = (chapterId: string): RerunJournal => ({
  version: 1,
  chapterId,
  chapterNumber: 1,
  floor: 1,
  rows: [],
  deltas: [],
  journals: [],
})

async function setup() {
  const { db, sqlite, runInTransaction } = await createTestDb()
  // Two stories so we can prove the survivor is untouched.
  for (const id of ['victim', 'survivor']) {
    await db.insert(stories).values({
      id,
      title: id,
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: `br_${id}`,
    })
    await db.insert(branches).values({ id: `br_${id}`, storyId: id, name: 'main', createdAt: 1 })
    await db.insert(storyEntries).values({
      id: `e_${id}`,
      branchId: `br_${id}`,
      position: 0,
      kind: 'opening',
      content: 'x',
      createdAt: 1,
    })
    await db.insert(entities).values({
      id: `c_${id}`,
      branchId: `br_${id}`,
      kind: 'character',
      name: 'K',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(pipelineRuns).values({
      runId: `run_${id}`,
      kind: 'generate',
      actionId: `act_${id}`,
      storyId: id,
      startedAt: 1,
    })
    await db.insert(reversalJournals).values({
      actionId: `act_rerun_${id}`,
      branchId: `br_${id}`,
      journal: emptyJournal(`chapter_${id}`),
      createdAt: 1,
    })
  }
  // Shared vault calendar must survive.
  await db
    .insert(vaultCalendars)
    .values({ id: 'cal_1', name: 'Earth', favorite: 0, createdAt: 1, updatedAt: 1 })
  storiesStore.__reset() // deleteStory re-hydrates at the end; this clears cross-test state
  embedderSwapStore.__reset()
  embeddingStatusStore.__reset()
  generationStore.__reset()
  undoRedoStore.__reset()
  __resetCaptureChanges()
  __resetCaptureMode()
  const listTables = async (): Promise<string[]> =>
    (
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
        name: string
      }[]
    ).map((row) => row.name)
  return { db, sqlite, listTables, ctx: { db, runInTransaction } }
}

// Reserves a run in `slot` on `branchId`, as the orchestrator registers one.
function startRunIn(slot: RunSlot, branchId: string): string {
  const runId = `run_${slot}_${branchId}`
  generationStore.startRun({
    runId,
    kind: slot === 'pass' ? PERIODIC_CLASSIFIER_KIND : CHAPTER_CLOSE_KIND,
    gateBehavior: 'hard-gate',
    interruptible: slot,
    beforeTurn: false,
    actionId: `act_${runId}`,
    storyId: null,
    branchId,
    abortController: new AbortController(),
    currentPhase: '',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  })
  return runId
}

// Records `slot` deferred on `branchId` as an interrupt does: a run reserved, then aborted.
function deferOn(branchId: string, slot: DeferredWorkKind): void {
  generationStore.abortRun(startRunIn(slot, branchId), 'aborted')
}

// Holds `branchId` as a re-run does whose abort's reversal didn't commit.
function holdOn(branchId: string): void {
  generationStore.abortRun(startRunIn('rerun', branchId), 'aborted', { unreversed: true })
}

describe('deleteStory', () => {
  it('removes the whole owned graph and leaves other stories + vault intact', async () => {
    const { db, listTables, ctx } = await setup()
    await deleteStory('victim', ctx, listTables)

    expect((await db.select().from(stories)).map((r) => r.id)).toEqual(['survivor'])
    expect((await db.select().from(branches)).map((r) => r.id)).toEqual(['br_survivor'])
    expect((await db.select().from(storyEntries)).map((r) => r.branchId)).toEqual(['br_survivor'])
    expect((await db.select().from(entities)).map((r) => r.branchId)).toEqual(['br_survivor'])
    expect((await db.select().from(pipelineRuns)).map((r) => r.storyId)).toEqual(['survivor'])
    expect((await db.select().from(reversalJournals)).map((r) => r.branchId)).toEqual([
      'br_survivor',
    ])
    // Shared vault calendar untouched.
    expect((await db.select().from(vaultCalendars)).length).toBe(1)
    // Store reflects the delete.
    expect(storiesStore.getStories().rows.map((r) => r.id)).toEqual(['survivor'])
  })

  it('prunes only the deleted story failure and does not restore it when the id is reused', async () => {
    const { db, listTables, ctx } = await setup()
    storiesStore.setOpenFailure({ storyId: 'victim', kind: 'settings-corrupt' })
    storiesStore.setOpenFailure({ storyId: 'survivor', kind: 'definition-corrupt' })

    await deleteStory('victim', ctx, listTables)

    expect(storiesStore.getStories().openFailures).toEqual({
      survivor: 'definition-corrupt',
    })

    await db.insert(stories).values({
      id: 'victim',
      title: 'replacement',
      status: 'active',
      favorite: 0,
      createdAt: 2,
      updatedAt: 2,
    })
    await rehydrateStories(db)

    expect(storiesStore.getStories().openFailures).toEqual({
      survivor: 'definition-corrupt',
    })
  })

  it('prunes the deleted story upgrade deferral and keeps the survivor one', async () => {
    const { listTables, ctx } = await setup()
    embedderSwapStore.deferUpgrade('victim')
    embedderSwapStore.deferUpgrade('survivor')

    await deleteStory('victim', ctx, listTables)

    expect(embedderSwapStore.getState().upgradeDeferred).toEqual(new Set(['survivor']))
  })

  it('keeps the upgrade deferral when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    embedderSwapStore.deferUpgrade('victim')
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(embedderSwapStore.getState().upgradeDeferred).toEqual(new Set(['victim']))
  })

  it('prunes the deleted story last swap error and keeps the survivor one', async () => {
    const { listTables, ctx } = await setup()
    embedderSwapStore.setLastError('victim', 'provider down')
    embedderSwapStore.setLastError('survivor', 'ORT init failed')

    await deleteStory('victim', ctx, listTables)

    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(
      new Map([['survivor', 'ORT init failed']]),
    )
  })

  it('keeps the last swap error when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    embedderSwapStore.setLastError('victim', 'provider down')
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(embedderSwapStore.getState().lastErrorByStory).toEqual(
      new Map([['victim', 'provider down']]),
    )
  })

  it("drops the deleted story's count of failed capture writes and keeps the survivor's", async () => {
    const { listTables, ctx } = await setup()
    __setFailedCaptureWrites('victim', 2)
    __setFailedCaptureWrites('survivor', 1)

    await deleteStory('victim', ctx, listTables)

    expect(failedCaptureWrites('victim')).toBe(0)
    expect(failedCaptureWrites('survivor')).toBe(1)
  })

  it('keeps the count of failed capture writes when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    __setFailedCaptureWrites('victim', 2)
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(failedCaptureWrites('victim')).toBe(2)
  })

  it('prunes the deleted story stale count and keeps the survivor one', async () => {
    const { listTables, ctx } = await setup()
    embeddingStatusStore.setStatus('victim', 5)
    embeddingStatusStore.setStatus('survivor', 2)

    await deleteStory('victim', ctx, listTables)

    expect(embeddingStatusStore.getState().staleByStory).toEqual({ survivor: 2 })
  })

  describe('with a stale-count refresh in flight', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('drops the count that refresh would publish for the deleted story', async () => {
      const { db, listTables, ctx } = await setup()
      await db
        .update(stories)
        .set({ settings: STORY_SETTINGS_DEFAULTS })
        .where(eq(stories.id, 'victim'))
      // The count reads through the platform bridge: hold its first query until the delete lands.
      let reached = (): void => {}
      let release = (): void => {}
      const reachedCount = new Promise<void>((resolve) => {
        reached = resolve
      })
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      vi.stubGlobal('window', {
        aventurasDb: {
          query: async () => {
            reached()
            await released
            return { rows: [[5]] }
          },
        },
      })
      const refresh = refreshEmbeddingStatus('victim', ctx)
      await reachedCount

      await deleteStory('victim', ctx, listTables)
      release()
      await refresh

      expect(embeddingStatusStore.getState().staleByStory).toEqual({})
    })
  })

  it('keeps the stale count when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    embeddingStatusStore.setStatus('victim', 5)
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(embeddingStatusStore.getState().staleByStory).toEqual({ victim: 5 })
  })

  async function storyRowsOf(db: Awaited<ReturnType<typeof setup>>['db'], id: string) {
    return db.select({ id: stories.id }).from(stories).where(eq(stories.id, id))
  }

  it('refuses, writing nothing, while a run is registered on one of its branches', async () => {
    const { db, listTables, ctx } = await setup()
    startRunIn('close', 'br_victim')

    expect(await deleteStory('victim', ctx, listTables)).toEqual({
      status: 'rejected',
      code: 'story-busy',
    })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(1)
  })

  it('refuses, writing nothing, while a turn is pending on one of its branches', async () => {
    const { db, listTables, ctx } = await setup()
    let result: Awaited<ReturnType<typeof deleteStory>> | undefined
    await generationStore.bracketPendingTurn('br_victim', async () => {
      result = await deleteStory('victim', ctx, listTables)
    })

    expect(result).toEqual({ status: 'rejected', code: 'story-busy' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(1)
  })

  // A failed regenerate's follow-up sweep runs after its mark has ended.
  it("refuses, writing nothing, while a turn's body runs on past its mark", async () => {
    const { db, listTables, ctx } = await setup()
    let result: Awaited<ReturnType<typeof deleteStory>> | undefined
    await generationStore.bracketPendingTurn('br_victim', async (endMark) => {
      endMark()
      result = await deleteStory('victim', ctx, listTables)
    })

    expect(result).toEqual({ status: 'rejected', code: 'story-busy' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(1)
  })

  it('refuses, writing nothing, while a reversal is in progress', async () => {
    const { db, listTables, ctx } = await setup()
    generationStore.setReversalInProgress(true)

    expect((await deleteStory('victim', ctx, listTables)).status).toBe('rejected')
    expect(await storyRowsOf(db, 'victim')).toHaveLength(1)
  })

  it('refuses swap-pending, writing nothing, while an embedder operation holds the story', async () => {
    const { db, listTables, ctx } = await setup()
    let result: Awaited<ReturnType<typeof deleteStory>> | undefined
    await runExclusive('victim', async () => {
      result = await deleteStory('victim', ctx, listTables)
    })

    expect(result).toEqual({ status: 'rejected', code: 'swap-pending' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(1)
  })

  it('deletes a story whose interrupted swap left only its stored marker', async () => {
    const { db, listTables, ctx } = await setup()
    await db
      .update(stories)
      .set({ settings: { ...STORY_SETTINGS_DEFAULTS, embedding_swap_target: 'next-embedder' } })
      .where(eq(stories.id, 'victim'))

    expect(await deleteStory('victim', ctx, listTables)).toEqual({ status: 'deleted' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(0)
  })

  it('deletes under an embedder operation on another story', async () => {
    const { db, listTables, ctx } = await setup()
    let result: Awaited<ReturnType<typeof deleteStory>> | undefined
    await runExclusive('survivor', async () => {
      result = await deleteStory('victim', ctx, listTables)
    })

    expect(result).toEqual({ status: 'deleted' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(0)
  })

  it("deletes under a run or a pending turn on another story's branch", async () => {
    const { db, listTables, ctx } = await setup()
    startRunIn('close', 'br_survivor')
    let result: Awaited<ReturnType<typeof deleteStory>> | undefined
    await generationStore.bracketPendingTurn('br_survivor', async () => {
      result = await deleteStory('victim', ctx, listTables)
    })

    expect(result).toEqual({ status: 'deleted' })
    expect(await storyRowsOf(db, 'victim')).toHaveLength(0)
  })

  it('drops the records of every deleted branch and keeps another story’s', async () => {
    const { db, listTables, ctx } = await setup()
    await db
      .insert(branches)
      .values({ id: 'br_victim_alt', storyId: 'victim', name: 'alt', createdAt: 1 })
    // The hold goes first: a pass's or a close's end clears its branch's re-run record.
    for (const branchId of ['br_victim', 'br_victim_alt', 'br_survivor']) {
      holdOn(branchId)
      deferOn(branchId, 'pass')
      deferOn(branchId, 'close')
      generationStore.setPendingClose(branchId, { endEntryId: `e_${branchId}` })
      generationStore.setPendingRerun(branchId, { chapterId: `chapter_${branchId}` })
    }
    expect(generationStore.getTxState().heldBranches.size).toBe(3)
    expect(generationStore.getTxState().pendingRerun.size).toBe(3)

    await deleteStory('victim', ctx, listTables)

    const { deferred, pendingClose, pendingRerun, heldBranches } = generationStore.getTxState()
    expect([...deferred.keys()]).toEqual(['br_survivor'])
    expect([...pendingClose.keys()]).toEqual(['br_survivor'])
    expect([...pendingRerun.keys()]).toEqual(['br_survivor'])
    expect([...heldBranches.keys()]).toEqual(['br_survivor'])
    expect(deferred.get('br_survivor')).toEqual({ pass: true, close: true })
    expect(pendingClose.get('br_survivor')).toEqual({ endEntryId: 'e_br_survivor' })
    expect(pendingRerun.get('br_survivor')).toEqual({ chapterId: 'chapter_br_survivor' })
    expect(heldBranches.get('br_survivor')).toEqual({ storyId: null })
  })

  it('keeps the records when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    holdOn('br_victim')
    deferOn('br_victim', 'close')
    generationStore.setPendingClose('br_victim', { endEntryId: 'e_victim' })
    generationStore.setPendingRerun('br_victim', { chapterId: 'chapter_victim' })
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    const { deferred, pendingClose, pendingRerun, heldBranches } = generationStore.getTxState()
    expect(deferred.get('br_victim')).toEqual({ close: true })
    expect(pendingClose.get('br_victim')).toEqual({ endEntryId: 'e_victim' })
    expect(pendingRerun.get('br_victim')).toEqual({ chapterId: 'chapter_victim' })
    expect(heldBranches.get('br_victim')).toEqual({ storyId: null })
  })

  it("drops the redo stack of every deleted branch and keeps another story's", async () => {
    const { db, listTables, ctx } = await setup()
    await db
      .insert(branches)
      .values({ id: 'br_victim_alt', storyId: 'victim', name: 'alt', createdAt: 1 })
    for (const branchId of ['br_victim', 'br_victim_alt', 'br_survivor'])
      undoRedoStore.pushRedoGroup(__redoGroupForTest(branchId))

    await deleteStory('victim', ctx, listTables)

    expect(undoRedoStore.__branches()).toEqual(['br_survivor'])
  })

  it('keeps every redo stack when the delete does not commit', async () => {
    const { db, listTables, ctx } = await setup()
    await db
      .insert(branches)
      .values({ id: 'br_victim_alt', storyId: 'victim', name: 'alt', createdAt: 1 })
    for (const branchId of ['br_victim', 'br_victim_alt', 'br_survivor'])
      undoRedoStore.pushRedoGroup(__redoGroupForTest(branchId))
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(undoRedoStore.__branches()).toEqual(['br_victim', 'br_victim_alt', 'br_survivor'])
  })

  it("drops the deep request of every deleted branch and keeps another story's", async () => {
    const { db, listTables, ctx } = await setup()
    await db
      .insert(branches)
      .values({ id: 'br_victim_alt', storyId: 'victim', name: 'alt', createdAt: 1 })
    const all = ['br_victim', 'br_victim_alt', 'br_survivor']
    for (const branchId of all) setDeepRequested(branchId, true)

    await deleteStory('victim', ctx, listTables)

    expect(all.filter((branchId) => isDeepRequested(branchId))).toEqual(['br_survivor'])
  })

  it('keeps every deep request when the delete does not commit', async () => {
    const { listTables, ctx } = await setup()
    const all = ['br_victim', 'br_survivor']
    for (const branchId of all) setDeepRequested(branchId, true)
    const failingCtx = { ...ctx, runInTransaction: () => Promise.reject(new Error('write failed')) }

    await expect(deleteStory('victim', failingCtx, listTables)).rejects.toThrow('write failed')

    expect(all.filter((branchId) => isDeepRequested(branchId))).toEqual(all)
  })

  it('is a no-op-safe full sweep across every owned table (empty tables included)', async () => {
    const { db, listTables, ctx } = await setup()
    await deleteStory('victim', ctx, listTables)
    for (const t of [
      chapters,
      lore,
      threads,
      happenings,
      happeningInvolvements,
      happeningAwareness,
      characterRelationships,
      branchEraFlips,
      translations,
      probeCaptures,
      deltas,
      reversalJournals,
      entryAssets,
    ]) {
      const rows = await db.select().from(t)
      // Only the survivor's rows remain, the seeded journal among them.
      expect(rows.every((r) => !('branchId' in r) || r.branchId !== 'br_victim')).toBe(true)
    }
  })

  // A run row that names a branch but no story is reached only through BRANCH_SCOPED, and the
  // branches delete would fail its foreign key; a row with no branch only by story id.
  it('removes its run rows with a branch or without one, and keeps another story’s', async () => {
    const { db, listTables, ctx } = await setup()
    await db.insert(pipelineRuns).values([
      {
        runId: 'run_victim_branch_only',
        kind: 'per-turn',
        actionId: 'act_vb',
        storyId: null,
        branchId: 'br_victim',
        startedAt: 2,
      },
      {
        runId: 'run_victim_stamped',
        kind: 'per-turn',
        actionId: 'act_vs',
        storyId: 'victim',
        branchId: 'br_victim',
        startedAt: 2,
      },
      {
        runId: 'run_survivor_stamped',
        kind: 'per-turn',
        actionId: 'act_ss',
        storyId: 'survivor',
        branchId: 'br_survivor',
        startedAt: 2,
      },
    ])

    await deleteStory('victim', ctx, listTables)

    const left = await db.select({ runId: pipelineRuns.runId }).from(pipelineRuns)
    expect(left.map((r) => r.runId).sort()).toEqual(['run_survivor', 'run_survivor_stamped'])
  })

  it('cascade covers exactly the schema branch-scoped tables (no future orphans)', () => {
    // Every branch_id table, run bookkeeping included, dies with its story: MUST be cascaded.
    // Catches one dropped from BRANCH_SCOPED, or a new one added without wiring the cascade.
    const schemaBranchTables = (Object.values(dbSchema) as SQLiteTable[])
      .filter((t) => 'branchId' in getTableColumns(t))
      .map(getTableName)
      .sort()
    const cascadeTables = BRANCH_SCOPED.map(getTableName).sort()
    expect(cascadeTables).toEqual(schemaBranchTables)
  })
})

describe('deleteStory — vec0 cleanup', () => {
  // vec0 tables are virtual, so they are invisible to dbSchema and to any
  // Drizzle cascade; nothing but an explicit delete reaches them.
  type Sqlite = Awaited<ReturnType<typeof setup>>['sqlite']

  function seedVectors(sqlite: Sqlite) {
    // A second dim family, as a kept or abandoned model swap would leave behind.
    for (const stmt of ensureVecTablesSql(768)) sqlite.exec(stmt)
    for (const dim of [384, 768]) {
      for (const story of ['victim', 'survivor']) {
        plantVec(sqlite, {
          kind: 'entity',
          id: `c_${story}`,
          branchId: `br_${story}`,
          modelId: 'm',
          dim,
          sourceHash: sourceHash('h'),
          vector: new Uint8Array(new Float32Array(dim).fill(0.1).buffer),
        })
      }
    }
  }

  function vecBranches(sqlite: Sqlite, dim: number): string[] {
    return (
      sqlite.prepare(`SELECT branch_id FROM entities_vec_${dim} ORDER BY branch_id`).all() as {
        branch_id: string
      }[]
    ).map((r) => r.branch_id)
  }

  it('removes the deleted story vectors from every dim family, keeping other branches', async () => {
    const { sqlite, listTables, ctx } = await setup()
    seedVectors(sqlite)
    expect(vecBranches(sqlite, 384)).toEqual(['br_survivor', 'br_victim'])
    expect(vecBranches(sqlite, 768)).toEqual(['br_survivor', 'br_victim'])

    await deleteStory('victim', ctx, listTables)

    expect(vecBranches(sqlite, 384)).toEqual(['br_survivor'])
    expect(vecBranches(sqlite, 768)).toEqual(['br_survivor'])
  })

  it('skips vec0 shadow tables, which a family delete must never write', async () => {
    const { listTables } = await setup()
    const names = await listTables()
    const shadows = [
      'entities_vec_384_info',
      'entities_vec_384_auxiliary',
      'entities_vec_384_metadatatext00',
      'entities_vec_384_vector_chunks00',
    ]

    expect(names).toEqual(expect.arrayContaining(shadows))
    expect(names.filter(isVecFamilyTable)).toContain('entities_vec_384')
    for (const shadow of shadows) expect(names.filter(isVecFamilyTable)).not.toContain(shadow)
  })

  it('builds no ops when the story had no branches', () => {
    expect(deleteBranchVecOps(['entities_vec_384'], [])).toEqual([])
  })
})
