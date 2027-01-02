import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  chapterRows,
  closeOn,
  entryRows,
  installChapterDeleteHooks,
  logRows,
} from '@/lib/actions/chapters/__tests__/chapter-delete-fixture'
import { resolveModel, type generateStructured, type GenerateStructuredResult } from '@/lib/ai'
import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { branches, chapters, type Chapter } from '@/lib/db'
import {
  appSettingsStore,
  awaitRunTerminal,
  currentStoryStore,
  generationStore,
  hydrateAppSettings,
  type AppSettingsSnapshot,
} from '@/lib/stores'

import { openCloseFixture, type CloseFixture } from './__tests__/close-fixture'
import { ensureChapterClosePipelineRegistered } from './chapter-close'
import {
  chapterMetadataSchema,
  chapterPartSummarySchema,
  type ChapterMetadata,
} from './chapter-metadata-schema'
import {
  chapterSummaryRegenInputs,
  ensureChapterSummaryRegenPipelineRegistered,
  summaryRegenPhase,
} from './chapter-summary-regen'
import { expectRan, within } from '../__tests__/harness'
import { phaseContextFor } from '../__tests__/phase-context'
import { captureOf } from '../__tests__/turn-capture'
import { getPipeline } from '../authoring/registry'
import { pipelineEventBus } from '../runtime/event-bus'
import { runPipeline } from '../runtime/orchestrator'
import { preflightSnapshot, runPreflight } from '../runtime/preflight'
import type { PhaseEmittedEvent, TxResult } from '../types'

const { generateStructuredMock } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateStructured: generateStructuredMock,
}))

installChapterDeleteHooks(generateStructuredMock)

// Chapters 1 to 3 as their closes named them, two turns each; no summary is in the fixture's prose.
const CLOSED: readonly ChapterMetadata[] = [
  {
    title: 'The Ferry Town',
    summary: 'Wren comes to Harrow in the rain and hears who runs the night crossing.',
    theme: 'arrival',
    keywords: ['harrow', 'ferry'],
  },
  {
    title: 'The Courier Price',
    summary: 'Tobin takes silver for the crossing and poles Wren out onto the river.',
    theme: 'a bargain',
    keywords: ['tobin', 'silver'],
  },
  {
    title: 'The Far Bank',
    summary: 'Wren learns who taxes the far bank and is let ashore.',
    theme: 'a guarded passage',
    keywords: ['syndicate', 'jetty'],
  },
]

const AGAIN: ChapterMetadata = {
  title: 'Night Water',
  summary: 'Wren crosses at night and finds the far bank already held.',
  theme: 'a dark crossing',
  keywords: ['night', 'river', 'toll'],
}

const PART: GenerateStructuredResult<{ summary: string }> = {
  status: 'ok',
  value: { summary: 'Wren goes a little further.' },
  recoverable: [],
}

let fx: CloseFixture
/** The three rows as their closes left them. */
let closed: Chapter[]

const isPartCall = (schema: unknown): boolean => schema === chapterPartSummarySchema

/**
 * A part's call answers a part summary; the merge, and a chapter in one part, `metadata`. `onCall`
 * runs first, with the call's number from 1.
 */
function answer(metadata: ChapterMetadata, onCall?: (call: number) => Promise<void> | void): void {
  let call = 0
  generateStructuredMock.mockImplementation(async (_target, _prompt, schema) => {
    call += 1
    await onCall?.(call)
    const whole = { status: 'ok', value: metadata, recoverable: [] }
    return (isPartCall(schema) ? PART : whole) as never
  })
}

async function regen(chapterId: string): Promise<TxResult> {
  return expectRan(
    await runPipeline(CHAPTER_SUMMARY_REGEN_KIND, {
      storyId: fx.storyId,
      branchId: fx.branchId,
      db: fx.ctx.db,
      runInTransaction: fx.ctx.runInTransaction,
      inputs: { chapterId },
    }),
  )
}

// Cancel, as the banner presses it: the abort is synchronous, the promise the run's end.
function cancel(): Promise<void> {
  return awaitRunTerminal(CHAPTER_SUMMARY_REGEN_KIND, fx.branchId, 'cancel')
}

/** Everything a run could write: the chapter rows, every entry (a system one too) and the log. */
async function stored() {
  return {
    chapters: await chapterRows(fx),
    entries: await entryRows(fx),
    log: await logRows(fx),
  }
}

function promptOf(call: number): string {
  const [, { system, user }] = generateStructuredMock.mock.calls[call]
  return `${system}\n${user}`
}

const callKinds = (): string[] =>
  generateStructuredMock.mock.calls.map(([, , schema]) => {
    if (isPartCall(schema)) return 'part'
    return (schema as unknown) === chapterMetadataSchema ? 'chapter' : 'other'
  })

const modelsAsked = (): string[] =>
  generateStructuredMock.mock.calls.map(([target, , , config]) => {
    const resolved = resolveModel(target, config)
    return resolved.ok ? resolved.modelId : resolved.kind
  })

// An App Settings write: hydrate re-parses the edited live settings.
async function rewire(edit: (settings: AppSettingsSnapshot) => AppSettingsSnapshot): Promise<void> {
  const next = edit(appSettingsStore.getAppSettings())
  expect(await hydrateAppSettings(async () => next)).toEqual({ status: 'ok' })
}

// Half of 40 is under every turn's tokens, so each turn is a part of its own: chapter 1, the
// opening and two turns, cuts into three.
const withThreePartWindow = (settings: AppSettingsSnapshot): AppSettingsSnapshot => ({
  ...settings,
  providers: settings.providers.map((provider) => ({
    ...provider,
    contextWindowOverrides: { 'lore-model': 40 },
  })),
})

// A start entry that is gone leaves the range without a bound, so it reads as holding nothing.
async function emptyRangeOf(chapter: Chapter): Promise<void> {
  await fx.ctx.db
    .update(chapters)
    .set({ startEntryId: 'entry_gone' })
    .where(eq(chapters.id, chapter.id))
}

// The stores no longer hold the run's branch, as after another branch opened.
function openElsewhere(): void {
  const open = currentStoryStore.getCurrentStory()
  if (open === null) throw new Error('no story is open')
  currentStoryStore.set({ ...open, branchId: 'br_elsewhere' })
}

describe('chapterSummaryRegenInputs', () => {
  it.each<[unknown, { chapterId: string } | null]>([
    [undefined, null],
    [null, null],
    ['chap_1', null],
    [{}, null],
    [{ chapterId: 3 }, null],
    [{ chapterId: 'chap_1', other: true }, { chapterId: 'chap_1' }],
  ])('narrows %o to %o', (inputs, narrowed) => {
    expect(chapterSummaryRegenInputs(inputs)).toEqual(narrowed)
  })
})

describe('the chapter-summary-regen declaration', () => {
  beforeEach(async () => {
    ensureChapterSummaryRegenPipelineRegistered()
    ensureChapterClosePipelineRegistered()
    fx = await openCloseFixture()
  })

  // generation-pipeline.md → V1 declarations. toEqual fails on any field declared besides these.
  it('is one lore-mgmt phase, hard-gate, blocked by its five kinds and not interruptible', () => {
    expect(getPipeline(CHAPTER_SUMMARY_REGEN_KIND)).toEqual({
      kind: 'chapter-summary-regen',
      phases: [
        { name: 'chapter-metadata', run: summaryRegenPhase, resolves: [{ target: 'lore-mgmt' }] },
      ],
      affordance: 'pill-and-banner',
      gateBehavior: 'hard-gate',
      concurrencyPolicy: {
        blockedBy: [
          'per-turn',
          'periodic-classifier',
          'chapter-close',
          'chapter-summary-regen',
          'suggestion-refresh',
        ],
      },
    })
  })

  it('registers once, however often it is ensured', () => {
    const first = getPipeline(CHAPTER_SUMMARY_REGEN_KIND)

    expect(() => ensureChapterSummaryRegenPipelineRegistered()).not.toThrow()
    expect(getPipeline(CHAPTER_SUMMARY_REGEN_KIND)).toBe(first)
  })

  it('passes pre-flight on a model flagged off for tool calling, which a close refuses', async () => {
    await rewire((settings) => ({
      ...settings,
      providers: settings.providers.map((provider) => ({
        ...provider,
        cachedModels: [{ id: 'lore-model', capabilities: { toolCalling: false } }],
      })),
    }))
    const snapshot = preflightSnapshot(undefined)

    expect(runPreflight(getPipeline(CHAPTER_SUMMARY_REGEN_KIND), snapshot)).toBeNull()
    expect(runPreflight(getPipeline(CHAPTER_CLOSE_KIND), snapshot)).toMatchObject({
      failure: 'tool-calling-off',
    })
  })

  it('fails pre-flight on its own phase with lore-mgmt unassigned', async () => {
    await rewire((settings) => ({ ...settings, assignments: {} }))

    expect(
      runPreflight(getPipeline(CHAPTER_SUMMARY_REGEN_KIND), preflightSnapshot(undefined)),
    ).toEqual({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'lore-mgmt',
      phaseName: 'chapter-metadata',
    })
  })

  // runPipeline's types demand the input, so only a phase driven by hand can miss it.
  it('fails phase-logic when its input names no chapter', async () => {
    const phase = summaryRegenPhase(
      phaseContextFor({ ...fx.ctx, storyId: fx.storyId, branchId: fx.branchId, inputs: {} }),
    )

    expect(await phase.next()).toEqual({
      done: true,
      value: {
        status: 'failed',
        error: {
          kind: 'phase-logic',
          phaseName: 'chapter-metadata',
          detail: 'chapter-summary-regen: no chapter named',
        },
      },
    })
  })
})

describe('a regeneration', () => {
  beforeEach(async () => {
    ensureChapterSummaryRegenPipelineRegistered()
    fx = await openCloseFixture()
    for (const [index, metadata] of CLOSED.entries()) {
      answer(metadata)
      await closeOn(fx, fx.replyIds[2 * index + 1])
    }
    closed = await chapterRows(fx)
    generateStructuredMock.mockReset()
  })

  it('writes one lore_agent delta on the end entry, holding only the fields that changed', async () => {
    const before = await stored()
    // The close's own columns are set, so the row comparison below can see one move.
    expect(closed[1]).toMatchObject({ sequenceNumber: 2, closeReport: { version: 1 } })
    const changed = { title: AGAIN.title, summary: AGAIN.summary }
    answer({ ...CLOSED[1], ...changed })

    const run = await regen(closed[1].id)

    expect(run.outcome).toBe('completed')
    const after = await stored()
    expect(after.log.slice(1)).toEqual(before.log)
    expect(after.log[0]).toMatchObject({
      actionId: run.actionId,
      source: 'lore_agent',
      op: 'update',
      targetTable: 'chapters',
      targetId: closed[1].id,
      entryId: closed[1].endEntryId,
    })
    expect(after.log[0].undoPayload).toEqual({
      title: CLOSED[1].title,
      summary: CLOSED[1].summary,
    })
    expect(after.chapters).toEqual([closed[0], { ...closed[1], ...changed }, closed[2]])
    expect(after.entries).toEqual(before.entries)
    expect(callKinds()).toEqual(['chapter'])
  })

  it.each([1, 2, 3])(
    'asks for chapter %i with the summary of the chapter before it alone',
    async (number) => {
      answer(AGAIN)

      expect((await regen(closed[number - 1].id)).outcome).toBe('completed')

      const prompt = promptOf(0)
      expect(CLOSED.map(({ summary }) => prompt.includes(summary))).toEqual(
        CLOSED.map((_, index) => index === number - 2),
      )
    },
  )

  it('asks a chapter over the window by parts, then merges, and tells the bus of each', async () => {
    await rewire(withThreePartWindow)
    const progress: PhaseEmittedEvent[] = []
    pipelineEventBus.subscribe('metadata_progress', (event) => progress.push(event))
    answer(AGAIN)

    expect((await regen(closed[0].id)).outcome).toBe('completed')

    expect(callKinds()).toEqual(['part', 'part', 'part', 'chapter'])
    expect(progress).toEqual([
      { type: 'metadata_progress', part: 1, total: 3, stage: 'part' },
      { type: 'metadata_progress', part: 2, total: 3, stage: 'part' },
      { type: 'metadata_progress', part: 3, total: 3, stage: 'part' },
      { type: 'metadata_progress', part: 3, total: 3, stage: 'merge' },
    ])
    expect((await chapterRows(fx))[0]).toEqual({ ...closed[0], ...AGAIN })
  })

  it('completes and emits nothing when the reply, normalized, repeats the row', async () => {
    const before = await stored()
    const emitted: string[] = []
    pipelineEventBus.subscribe('delta_emitted', (event) => emitted.push(event.action.kind))
    const { title, summary, theme, keywords } = CLOSED[1]
    answer({
      title: ` ${title} `,
      summary: `${summary}\n`,
      theme,
      keywords: [...keywords, ` ${keywords[0].toUpperCase()} `],
    })

    expect((await regen(closed[1].id)).outcome).toBe('completed')

    expect(callKinds()).toEqual(['chapter'])
    expect(emitted).toEqual([])
    expect(await stored()).toEqual(before)
  })

  it('takes the same keywords in another order as a change, of the keywords alone', async () => {
    const reordered = [...CLOSED[1].keywords].reverse()
    answer({ ...CLOSED[1], keywords: reordered })

    expect((await regen(closed[1].id)).outcome).toBe('completed')

    expect((await logRows(fx))[0].undoPayload).toEqual({ keywords: CLOSED[1].keywords })
    expect((await chapterRows(fx))[1]).toEqual({ ...closed[1], keywords: reordered })
  })

  it('takes a reply that only drops the last keyword as a change', async () => {
    const fewer = CLOSED[1].keywords.slice(0, 1)
    answer({ ...CLOSED[1], keywords: fewer })

    expect((await regen(closed[1].id)).outcome).toBe('completed')

    expect((await chapterRows(fx))[1]).toEqual({ ...closed[1], keywords: fewer })
  })

  // retrieval.md → What gets embedded per type: a chapter embeds its summary and theme.
  it.each<[string, Partial<ChapterMetadata>, 0 | 1]>([
    ['title', { title: AGAIN.title }, 0],
    ['keywords', { keywords: AGAIN.keywords }, 0],
    ['summary', { summary: AGAIN.summary }, 1],
    ['theme', { theme: AGAIN.theme }, 1],
  ])('leaves a fresh vector fresh unless its text changed: %s', async (_field, change, stale) => {
    await fx.ctx.db.update(chapters).set({ embeddingStale: 0 }).where(eq(chapters.id, closed[1].id))
    answer({ ...CLOSED[1], ...change })

    expect((await regen(closed[1].id)).outcome).toBe('completed')

    expect((await chapterRows(fx))[1]).toEqual({ ...closed[1], ...change, embeddingStale: stale })
  })

  describe('that fails', () => {
    it('writes nothing for a chapter that is not there, and asks no model', async () => {
      const before = await stored()

      expect(await regen('chap_gone')).toMatchObject({
        outcome: 'failed',
        error: {
          kind: 'phase-logic',
          phaseName: 'chapter-metadata',
          detail: 'chapter-summary-regen: chapter chap_gone not found',
        },
      })

      expect(generateStructuredMock).not.toHaveBeenCalled()
      expect(await stored()).toEqual(before)
    })

    it('does not find a chapter another branch holds', async () => {
      const sibling = 'br_sibling'
      await fx.ctx.db
        .insert(branches)
        .values({ id: sibling, storyId: fx.storyId, name: 'other', createdAt: 1 })
      await fx.ctx.db
        .insert(chapters)
        .values({ ...closed[1], id: 'chap_sibling', branchId: sibling })
      const before = await stored()

      expect(await regen('chap_sibling')).toMatchObject({
        outcome: 'failed',
        error: {
          kind: 'phase-logic',
          detail: 'chapter-summary-regen: chapter chap_sibling not found',
        },
      })

      expect(generateStructuredMock).not.toHaveBeenCalled()
      expect(await stored()).toEqual(before)
    })

    it('writes nothing for a range that holds no entry, and asks no model', async () => {
      await emptyRangeOf(closed[1])
      const before = await stored()

      expect(await regen(closed[1].id)).toMatchObject({
        outcome: 'failed',
        error: {
          kind: 'phase-logic',
          phaseName: 'chapter-metadata',
          detail: `chapter-summary-regen: chapter ${closed[1].id}'s range holds no entry`,
        },
      })

      expect(generateStructuredMock).not.toHaveBeenCalled()
      expect(await stored()).toEqual(before)
    })

    it('writes nothing when the call fails after its retries', async () => {
      const before = await stored()
      generateStructuredMock.mockResolvedValue({
        status: 'failed',
        error: { tier: 'provider', reason: 'network', detail: 'connect ECONNREFUSED' },
        recoverable: [],
      })

      expect(await regen(closed[1].id)).toMatchObject({
        outcome: 'failed',
        error: { kind: 'provider', reason: 'network' },
      })

      expect(await stored()).toEqual(before)
    })
  })

  describe('that is cancelled', () => {
    it('ends aborted during a held part call, deferring nothing and writing nothing', async () => {
      await rewire(withThreePartWindow)
      const before = await stored()
      const sent = Promise.withResolvers<void>()
      let calls = 0
      generateStructuredMock.mockImplementation(
        async (_target, _prompt, _schema, _config, signal) => {
          calls += 1
          if (calls < 2) return PART as never
          sent.resolve()
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true })
          })
          return { status: 'aborted', recoverable: [] } as never
        },
      )

      const run = regen(closed[0].id)
      await within(sent.promise, 'the second part call')
      await within(cancel(), 'the cancelled run')

      expect((await run).outcome).toBe('aborted')
      expect(callKinds()).toEqual(['part', 'part'])
      expect(await stored()).toEqual(before)
      expect(generationStore.getTxState().deferred.size).toBe(0)
    })

    // Past the last poll the call makes, so only the phase's own check hears it.
    it.each<[string, ChapterMetadata]>([
      ['one that differs', AGAIN],
      ['one that repeats the row', CLOSED[1]],
    ])('ends aborted when the Cancel lands with the last reply, %s', async (_reply, metadata) => {
      const before = await stored()
      answer(metadata, () => {
        void cancel()
      })

      expect((await regen(closed[1].id)).outcome).toBe('aborted')

      expect(await stored()).toEqual(before)
    })

    it('commits when the Cancel lands once the write is out', async () => {
      pipelineEventBus.subscribe('delta_emitted', () => {
        void cancel()
      })
      answer(AGAIN)

      expect((await regen(closed[1].id)).outcome).toBe('completed')

      expect((await chapterRows(fx))[1]).toEqual({ ...closed[1], ...AGAIN })
    })
  })

  // generation-pipeline.md → A run's settings.
  it('keeps every call on the model the run started with, whatever App Settings save meanwhile', async () => {
    await rewire(withThreePartWindow)
    answer(AGAIN, async (call) => {
      if (call !== 1) return
      await rewire((settings) => ({
        ...settings,
        assignments: { ...settings.assignments, 'lore-mgmt': 'prof_close_classifier' },
      }))
    })

    expect((await regen(closed[0].id)).outcome).toBe('completed')

    expect(callKinds()).toEqual(['part', 'part', 'part', 'chapter'])
    expect(modelsAsked()).toEqual(['lore-model', 'lore-model', 'lore-model', 'lore-model'])

    // The save did land: the next run asks the other model.
    generateStructuredMock.mockReset()
    answer(AGAIN)
    await regen(closed[0].id)
    expect(modelsAsked()).toEqual(['classifier-model'])
  })

  // observability.md → Run summary and outcome reporting, and Anchor attribution.
  describe('in the inspector', () => {
    const summaryOf = ({ id, sequenceNumber }: Chapter) => ({
      kind: 'chapter-summary-regen',
      chapterId: id,
      sequenceNumber,
    })

    it('names its chapter and anchors at the head entry, not the chapter end', async () => {
      answer(AGAIN)

      const run = await regen(closed[1].id)

      expect(closed[1].endEntryId).not.toBe(fx.replyIds[5])
      expect(captureOf(run.actionId)).toMatchObject({
        kind: 'chapter-summary-regen',
        outcome: 'completed',
        anchorEntryId: fx.replyIds[5],
        summary: summaryOf(closed[1]),
      })
    })

    it.each<[string, () => Promise<void> | void, () => string]>([
      ['its store reads', openElsewhere, () => 'chapter-summary-regen: branch not loaded'],
      [
        'its part cut',
        () => emptyRangeOf(closed[1]),
        () => `chapter-summary-regen: chapter ${closed[1].id}'s range holds no entry`,
      ],
    ])('still names its chapter when it fails at %s', async (_at, stage, detail) => {
      await stage()

      const run = await regen(closed[1].id)

      expect(run).toMatchObject({ outcome: 'failed', error: { detail: detail() } })
      expect(generateStructuredMock).not.toHaveBeenCalled()
      expect(captureOf(run.actionId)).toMatchObject({
        outcome: 'failed',
        summary: summaryOf(closed[1]),
      })
    })
  })
})
