import { describe, expect, it, vi } from 'vitest'

import type { generateStructured } from '@/lib/ai'
import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { pipelineRuns, type Chapter, type Delta } from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'
import { isStorySwapPending } from '@/lib/embedder-swap'
import {
  isClassifierHeld,
  pipelineEventBus,
  SUGGESTION_REFRESH_KIND,
  type BlockedBy,
  type ChapterMetadata,
  type ConfigFailureKind,
} from '@/lib/pipeline'
import { within } from '@/lib/pipeline/__tests__/harness'
import {
  METADATA_REPLY,
  setClassifierStatus,
  type CloseFixture,
} from '@/lib/pipeline/definitions/__tests__/close-fixture'
import {
  appSettingsStore,
  cancelStoryRuns,
  currentStoryStore,
  generationStore,
  hydrateAppSettings,
  isBranchHeld,
  isStoryBusy,
  RERUN_HELD,
  type OpenStory,
  type RunState,
} from '@/lib/stores'

import {
  chapterRows,
  entryRows,
  installChapterDeleteHooks,
  logRows,
  openClosed,
  writeCloseWork,
  type ClosedChapter,
} from './__tests__/chapter-delete-fixture'
import { getChapterDeletePreview } from './chapter-delete-preview'
import { MANUAL_CLOSE_REFUSAL } from './close-chain'
import { getCloseRerunPreview, startCloseRerun, type CloseRerunExpected } from './close-rerun'
import { startChapterSummaryRegen, type SummaryRegenResult } from './regenerate-summary'
import { removeChapter } from './remove-chapter'
import { saveChapter } from './save-chapter'
import { startManualClose } from './start-manual-close'
import { runClassifierNow } from '../classifier/run-now'
import { shownCounts } from '../story-entries/__tests__/shown-counts'
import { rollbackToEntry } from '../story-entries/operational'
import { redoLastAction, undoLastAction } from '../story-entries/undo'
import { refreshSuggestions } from '../suggestions/refresh-suggestions'
import { submitTurn } from '../turns/submit-turn'

const { generateStructuredMock } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateStructured: generateStructuredMock,
}))

installChapterDeleteHooks(generateStructuredMock)

// METADATA_REPLY is what the fixture's close stored; the theme stays as it was.
const AGAIN: ChapterMetadata = {
  title: 'Night Ferry',
  summary: 'Wren crosses at night and learns who holds the far bank.',
  theme: METADATA_REPLY.theme,
  keywords: ['ferry', 'toll'],
}

// What a confirm hands a re-run's start when it showed nothing to reverse.
const NOTHING_SHOWN: CloseRerunExpected = {
  shortcut: null,
  reversal: { createdLore: { count: 0, userEdited: false }, otherChanges: 0 },
}

function answer(value: ChapterMetadata): void {
  generateStructuredMock.mockResolvedValue({ status: 'ok', value, recoverable: [] })
}

/** Holds the metadata call open until a Cancel answers it; resolves once the call is sent. */
function holdCall(): Promise<void> {
  const sent = Promise.withResolvers<void>()
  generateStructuredMock.mockImplementation(async (_target, _prompt, _schema, _config, signal) => {
    sent.resolve()
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
    return { status: 'aborted', recoverable: [] } as never
  })
  return sent.promise
}

const regenerate = (c: ClosedChapter): Promise<SummaryRegenResult> =>
  startChapterSummaryRegen(c.fx.branchId, c.chapter.id, c.fx.ctx)

const runRows = (c: ClosedChapter) => c.fx.ctx.db.select().from(pipelineRuns)

function openStory(): OpenStory {
  const open = currentStoryStore.getCurrentStory()
  if (open === null) throw new Error('no story is open')
  return open
}

/** A run in the store with no pipeline behind it; the hooks' reset ends it. */
function storeOnlyRun(
  over: Pick<RunState, 'kind' | 'interruptible' | 'storyId' | 'branchId'>,
): RunState {
  const run: RunState = {
    ...over,
    runId: 'run_store_only',
    gateBehavior: 'hard-gate',
    beforeTurn: false,
    actionId: 'act_store_only',
    abortController: new AbortController(),
    currentPhase: '',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  }
  generationStore.startRun(run)
  return run
}

// As a re-run whose abort couldn't commit its reversal leaves the branch.
function holdUntilRestart({ storyId, branchId }: CloseFixture): void {
  const run = storeOnlyRun({ kind: CHAPTER_CLOSE_KIND, interruptible: 'rerun', storyId, branchId })
  generationStore.abortRun(run.runId, 'failed', { unreversed: true })
}

async function expectRefused(c: ClosedChapter, blockedBy: BlockedBy): Promise<void> {
  const before = await runRows(c)
  generateStructuredMock.mockClear()

  expect(await regenerate(c)).toEqual({ outcome: 'rejected', blockedBy })

  expect(await runRows(c)).toEqual(before)
  expect(generateStructuredMock).not.toHaveBeenCalled()
}

describe('startChapterSummaryRegen refuses', () => {
  it('a branch that is not the open story’s', async () => {
    const c = await openClosed()
    currentStoryStore.set({ ...openStory(), branchId: 'br_elsewhere' })
    await expectRefused(c, MANUAL_CLOSE_REFUSAL.branchNotOpen)

    currentStoryStore.__reset()
    await expectRefused(c, MANUAL_CLOSE_REFUSAL.branchNotOpen)
  })

  it('a branch held until a restart', async () => {
    const c = await openClosed()
    holdUntilRestart(c.fx)
    expect(isBranchHeld(generationStore.getTxState(), c.fx.branchId)).toBe(true)

    await expectRefused(c, RERUN_HELD)
  })

  // A reversal holds no run to block on, and this kind isn't interruptible: only the start refuses.
  it('a story with a reversal open, as busy', async () => {
    const c = await openClosed()
    generationStore.setReversalInProgress(true)

    await expectRefused(c, MANUAL_CLOSE_REFUSAL.busy)
  })

  it('a story with a turn pending, as busy', async () => {
    const c = await openClosed()

    await generationStore.bracketPendingTurn(c.fx.branchId, () =>
      expectRefused(c, MANUAL_CLOSE_REFUSAL.busy),
    )
  })

  // The gap before a re-run's chain reserves, which no `blockedBy` covers.
  it('a story whose re-run is about to start, as busy', async () => {
    const c = await openClosed()

    await generationStore.bracketPendingTurn(c.fx.branchId, async () => {
      generationStore.setPendingRerun(c.fx.branchId, { chapterId: c.chapter.id })
      await expectRefused(c, MANUAL_CLOSE_REFUSAL.busy)
    })
  })

  it('a story whose turn body still writes past its mark’s end, as busy', async () => {
    const c = await openClosed()
    const { storyId, branchId } = c.fx

    await generationStore.bracketPendingTurn(branchId, async (endEarly) => {
      endEarly()
      expect(isStoryBusy(generationStore.getTxState(), storyId, branchId)).toBe(false)
      await expectRefused(c, MANUAL_CLOSE_REFUSAL.busy)
    })
  })

  it('a pass on this story as busy, by its own check', async () => {
    const c = await openClosed()
    storeOnlyRun({
      kind: PERIODIC_CLASSIFIER_KIND,
      interruptible: 'pass',
      storyId: c.fx.storyId,
      branchId: c.fx.branchId,
    })

    await expectRefused(c, MANUAL_CLOSE_REFUSAL.busy)
  })

  it('a pass on another story’s branch by its kind, the orchestrator’s answer', async () => {
    const c = await openClosed()
    storeOnlyRun({
      kind: PERIODIC_CLASSIFIER_KIND,
      interruptible: 'pass',
      storyId: 'story_elsewhere',
      branchId: 'br_elsewhere',
    })

    await expectRefused(c, PERIODIC_CLASSIFIER_KIND)
  })

  it.each<[string, Partial<RunState>, BlockedBy]>([
    ['on this story, as busy', {}, MANUAL_CLOSE_REFUSAL.busy],
    [
      'on another story’s branch, by its kind',
      { storyId: 'story_elsewhere', branchId: 'br_elsewhere' },
      SUGGESTION_REFRESH_KIND,
    ],
  ])('a suggestion refresh in flight %s', async (_where, elsewhere, blockedBy) => {
    const c = await openClosed()
    const { storyId, branchId } = c.fx
    const refresh = { kind: SUGGESTION_REFRESH_KIND, interruptible: null, storyId, branchId }
    storeOnlyRun({ ...refresh, ...elsewhere })

    await expectRefused(c, blockedBy)
  })

  it('by the branch first, then the hold, then the busy story', async () => {
    const c = await openClosed()
    holdUntilRestart(c.fx)

    await generationStore.bracketPendingTurn(c.fx.branchId, async () => {
      await expectRefused(c, RERUN_HELD)
      currentStoryStore.set({ ...openStory(), branchId: 'br_elsewhere' })
      await expectRefused(c, MANUAL_CLOSE_REFUSAL.branchNotOpen)
    })
  })

  it.each<[string, () => Promise<void> | void, ConfigFailureKind]>([
    [
      'lore-mgmt has no profile assigned',
      async () => {
        const settings = { ...appSettingsStore.getAppSettings(), assignments: {} }
        expect(await hydrateAppSettings(async () => settings)).toEqual({ status: 'ok' })
      },
      'no-profile-assigned',
    ],
    [
      'the story’s override names a provider that is gone',
      () => {
        const open = openStory()
        const override = { providerId: 'prov_gone', modelId: 'lore-model' }
        currentStoryStore.set({
          ...open,
          settings: {
            ...open.settings,
            models: { ...open.settings.models, 'lore-mgmt': override },
          },
        })
      },
      'override-provider-missing',
    ],
  ])('before any run or marker when %s', async (_what, stage, failure) => {
    const c = await openClosed()
    await stage()
    const before = await runRows(c)

    expect(await regenerate(c)).toEqual({
      outcome: 'preflight-failed',
      error: {
        kind: 'config-resolver',
        failure,
        target: 'lore-mgmt',
        phaseName: 'chapter-metadata',
      },
    })

    expect(await runRows(c)).toEqual(before)
  })
})

describe('startChapterSummaryRegen starts', () => {
  type Staging = [
    what: string,
    stage: (fx: CloseFixture) => Promise<void> | void,
    isUp: (fx: CloseFixture) => Promise<boolean> | boolean,
  ]

  // Each refuses a close's re-run; `isUp` checks that the staging took.
  it.each<Staging>([
    [
      'a close owed on the open region',
      (fx) => generationStore.setPendingClose(fx.branchId, { endEntryId: fx.replyIds[5] }),
      (fx) => generationStore.getTxState().pendingClose.has(fx.branchId),
    ],
    [
      'an embedder swap pending',
      () => {
        const open = openStory()
        currentStoryStore.set({
          ...open,
          settings: { ...open.settings, embedding_swap_target: 'other-embedder' },
        })
      },
      (fx) => isStorySwapPending(fx.storyId),
    ],
    [
      'the classifier held',
      (fx) => setClassifierStatus(fx, { state: 'running', processedThrough: fx.entries.length }),
      (fx) => isClassifierHeld(fx.branchId, fx.ctx),
    ],
  ])('with %s', async (_what, stage, isUp) => {
    const c = await openClosed()
    await stage(c.fx)
    expect(await isUp(c.fx)).toBe(true)
    answer(AGAIN)

    expect(await regenerate(c)).toEqual({ outcome: 'updated' })

    expect((await chapterRows(c.fx))[0]).toEqual({ ...c.chapter, ...AGAIN })
    expect(await isUp(c.fx)).toBe(true)
  })

  // A turn or a run landing between the refusals and the reserve would have passed them all.
  it('and reserves its run before it yields', async () => {
    const c = await openClosed()
    answer(AGAIN)

    const running = regenerate(c)

    expect([...generationStore.getTxState().runs.values()].map((run) => run.kind)).toEqual([
      CHAPTER_SUMMARY_REGEN_KIND,
    ])
    expect(await running).toEqual({ outcome: 'updated' })
  })

  it('and resolves a commit as updated, or as unchanged when the reply repeats the row', async () => {
    const c = await openClosed()
    answer(AGAIN)

    expect(await regenerate(c)).toEqual({ outcome: 'updated' })
    const log = await logRows(c.fx)
    expect(await regenerate(c)).toEqual({ outcome: 'unchanged' })

    expect(await logRows(c.fx)).toEqual(log)
  })

  it('and hands on a failed run’s error', async () => {
    const { fx } = await openClosed()

    expect(await startChapterSummaryRegen(fx.branchId, 'chap_gone', fx.ctx)).toEqual({
      outcome: 'failed',
      error: {
        kind: 'phase-logic',
        phaseName: 'chapter-metadata',
        detail: 'chapter-summary-regen: chapter chap_gone not found',
      },
    })
  })

  // The run committed, so it must never read as a start that failed.
  it('and reads as updated, logged, when the read after the commit throws', async () => {
    const c = await openClosed()
    answer(AGAIN)
    let committed = false
    pipelineEventBus.subscribe('run_complete', () => {
      committed = true
    })
    const db = new Proxy(c.fx.ctx.db, {
      get(target, prop, receiver) {
        if (committed && prop === 'select') throw new Error('database is locked')
        return Reflect.get(target, prop, receiver) as unknown
      },
    })

    expect(
      await startChapterSummaryRegen(c.fx.branchId, c.chapter.id, { ...c.fx.ctx, db }),
    ).toEqual({ outcome: 'updated' })

    const [{ actionId }] = await logRows(c.fx)
    expect(
      getDiagnosticsSnapshot()
        .logEntries.filter((e) => e.kind === 'action_layer.summary_regen_check_failed')
        .map(({ level, actionId, fields }) => ({ level, actionId, fields })),
    ).toEqual([
      {
        level: 'warn',
        actionId,
        fields: { branchId: c.fx.branchId, error: 'database is locked' },
      },
    ])
  })

  it('and rejects when the run cannot begin, leaving none behind', async () => {
    const c = await openClosed()
    const db = new Proxy(c.fx.ctx.db, {
      get(target, prop, receiver) {
        if (prop === 'insert') throw new Error('disk full')
        return Reflect.get(target, prop, receiver) as unknown
      },
    })

    await expect(
      startChapterSummaryRegen(c.fx.branchId, c.chapter.id, { ...c.fx.ctx, db }),
    ).rejects.toThrow('disk full')

    expect(generationStore.hasActiveRun()).toBe(false)
  })
})

describe('a running regeneration', () => {
  it('refuses every other start, and ends aborted when the story is left', async () => {
    const c = await openClosed()
    const { storyId, branchId, ctx } = c.fx
    const ids = { storyId, branchId }
    const before = { entries: await entryRows(c.fx), log: await logRows(c.fx) }
    const sent = holdCall()
    const running = regenerate(c)
    await within(sent, 'the metadata call')
    const markers = await runRows(c)
    expect(markers.filter((run) => run.finishedAt === null).map((run) => run.kind)).toEqual([
      CHAPTER_SUMMARY_REGEN_KIND,
    ])
    const byKind = { outcome: 'rejected', blockedBy: CHAPTER_SUMMARY_REGEN_KIND }
    const asBusy = { outcome: 'rejected', blockedBy: MANUAL_CLOSE_REFUSAL.busy }

    expect(
      await submitTurn(ids, { content: 'I ask who holds the bank.', composerMode: 'do' }, ctx),
    ).toEqual({ ...byKind, converged: true })
    expect(await runClassifierNow(branchId, ctx)).toEqual(byKind)
    expect(await refreshSuggestions(ids, { refreshGuidance: '' }, ctx)).toEqual(byKind)
    expect(await startManualClose(branchId, c.fx.replyIds[4], ctx)).toEqual(asBusy)
    expect(await startCloseRerun(branchId, c.chapter.id, NOTHING_SHOWN, ctx)).toEqual(asBusy)
    expect(await regenerate(c)).toEqual(asBusy)
    expect(await removeChapter(branchId, c.chapter.id, 'whole', ctx)).toMatchObject({
      status: 'rejected',
      code: 'in-flight',
    })

    expect(await runRows(c)).toEqual(markers)
    expect({ entries: await entryRows(c.fx), log: await logRows(c.fx) }).toEqual(before)

    await within(cancelStoryRuns(storyId, branchId), 'the story-leave cancel')
    expect(await running).toEqual({ outcome: 'aborted' })
    expect(await chapterRows(c.fx)).toEqual([c.chapter])
    expect(await logRows(c.fx)).toEqual(before.log)
    expect(generationStore.getTxState().deferred.size).toBe(0)
  })
})

describe('a finished regeneration', () => {
  const regenDeltas = async (c: ClosedChapter): Promise<Delta[]> =>
    (await logRows(c.fx)).filter((d) => d.source === 'lore_agent')

  /** Regenerates the closed chapter with AGAIN's fields; resolves with the row it leaves. */
  async function regenerated(c: ClosedChapter): Promise<Chapter> {
    answer(AGAIN)
    expect(await regenerate(c)).toEqual({ outcome: 'updated' })
    const [row] = await chapterRows(c.fx)
    expect(row).toMatchObject(AGAIN)
    // A case's later "no such delta" would pass on a run this filter never matched.
    expect(await regenDeltas(c)).toHaveLength(1)
    return row
  }

  it('gives back the saved version on CTRL-Z, and its own fields on redo', async () => {
    const c = await openClosed()
    const { branchId, ctx } = c.fx
    const saved = {
      title: 'The Crossing',
      summary: 'Wren takes the night ferry.',
      theme: 'passage',
      keywords: ['harrow', 'ferry', 'night crossing'],
    }
    expect(await saveChapter({ row: c.chapter, draft: saved }, ctx)).toEqual({
      status: 'ok',
      id: c.chapter.id,
    })
    const [kept] = await chapterRows(c.fx)
    expect(kept).toEqual({ ...c.chapter, ...saved })
    const again = await regenerated(c)

    expect(await undoLastAction(branchId, ctx)).toStrictEqual({ status: 'ok' })
    expect(await chapterRows(c.fx)).toEqual([kept])
    expect(await regenDeltas(c)).toEqual([])

    expect(await redoLastAction(branchId, ctx)).toStrictEqual({ status: 'ok' })
    expect(await chapterRows(c.fx)).toEqual([again])
  })

  it('goes with its chapter on a delete, and adds nothing to what the confirm counts', async () => {
    const c = await openClosed()
    await writeCloseWork(c)
    const { branchId, ctx } = c.fx
    const preview = () => getChapterDeletePreview(branchId, c.chapter.id, openStory(), ctx)
    const before = await preview()
    expect(before).toMatchObject({ chapterNumber: 1, createdLore: { count: 1 } })
    await regenerated(c)

    expect(await preview()).toEqual(before)
    expect(await removeChapter(branchId, c.chapter.id, 'whole', ctx)).toEqual({ status: 'ok' })

    expect(await chapterRows(c.fx)).toEqual([])
    expect(await regenDeltas(c)).toEqual([])
  })

  it('outlives a re-run of its chapter’s close, its four fields as it wrote them', async () => {
    const c = await openClosed()
    await writeCloseWork(c)
    const { branchId, ctx } = c.fx
    const again = await regenerated(c)
    const shown = await getCloseRerunPreview(branchId, c.chapter.id, openStory(), ctx)
    if ('status' in shown) throw new Error(`the preview refused: ${shown.code}`)
    expect(shown.shortcut).toBeNull()
    generateStructuredMock.mockClear()

    const end = await startCloseRerun(
      branchId,
      c.chapter.id,
      { shortcut: null, reversal: shown.reversal },
      ctx,
    )

    if (!('result' in end)) throw new Error(`the re-run did not start: ${JSON.stringify(end)}`)
    expect(end).toMatchObject({ kind: CHAPTER_CLOSE_KIND, result: { outcome: 'completed' } })
    expect(generateStructuredMock).not.toHaveBeenCalled()
    const [row] = await chapterRows(c.fx)
    // The re-run's own report is on the row, so it did run over this one.
    expect(row.closeReport?.actionId).toBe(end.result.actionId)
    expect(row).toEqual({ ...again, closeReport: row.closeReport })
    expect(await regenDeltas(c)).toHaveLength(1)
  })

  it('stands through a rollback that leaves the branch on its chapter’s end entry', async () => {
    const c = await openClosed()
    const { branchId, ctx, entries } = c.fx
    const again = await regenerated(c)
    // The target is the first entry removed.
    const after = entries[entries.findIndex((e) => e.id === c.endEntryId) + 1]
    const counts = await shownCounts(branchId, after.id, ctx)

    expect(await rollbackToEntry(branchId, after.id, ctx, { expectedCounts: counts })).toEqual({
      status: 'ok',
      counts,
    })

    expect((await entryRows(c.fx)).at(-1)?.id).toBe(c.endEntryId)
    expect(await chapterRows(c.fx)).toEqual([again])
    expect(await regenDeltas(c)).toHaveLength(1)
  })

  it.each<[string, (c: ClosedChapter) => string]>([
    ['its end entry', (c) => c.endEntryId],
    ['an earlier entry of it', (c) => c.fx.replyIds[1]],
  ])('goes with its chapter on a rollback to %s, uncounted', async (_target, targetOf) => {
    const c = await openClosed()
    const { branchId, ctx } = c.fx
    const target = targetOf(c)
    const counts = await shownCounts(branchId, target, ctx)
    expect(counts.chapters).toBe(1)
    await regenerated(c)

    expect(await shownCounts(branchId, target, ctx)).toEqual(counts)
    expect(await rollbackToEntry(branchId, target, ctx, { expectedCounts: counts })).toEqual({
      status: 'ok',
      counts,
    })

    expect(await chapterRows(c.fx)).toEqual([])
    expect(await regenDeltas(c)).toEqual([])
  })
})
