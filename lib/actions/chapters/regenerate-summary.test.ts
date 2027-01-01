import { describe, expect, it, vi } from 'vitest'

import type { generateStructured } from '@/lib/ai'
import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import { pipelineRuns } from '@/lib/db'
import { getDiagnosticsSnapshot } from '@/lib/diagnostics'
import { isStorySwapPending } from '@/lib/embedder-swap'
import {
  isClassifierHeld,
  pipelineEventBus,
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
  type ClosedChapter,
} from './__tests__/chapter-delete-fixture'
import { MANUAL_CLOSE_REFUSAL } from './close-chain'
import { startCloseRerun, type CloseRerunExpected } from './close-rerun'
import { startChapterSummaryRegen, type SummaryRegenResult } from './regenerate-summary'
import { removeChapter } from './remove-chapter'
import { startManualClose } from './start-manual-close'
import { runClassifierNow } from '../classifier/run-now'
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
        .map(({ level, fields }) => ({ level, fields })),
    ).toEqual([
      {
        level: 'warn',
        fields: { branchId: c.fx.branchId, actionId, error: 'database is locked' },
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
