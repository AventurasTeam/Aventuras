import { and, asc, eq, gt, gte, lte, ne, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { applyDeltaActionGroupWithOutcomes } from '@/lib/actions/delta/apply-delta-action'
import { isContentEditDelta } from '@/lib/actions/story-entries/classifier-facts'
import type { ActionOutcome, GroupOutcome, PipelineAction } from '@/lib/actions/types'
import {
  generateStructured,
  generateToolStep,
  type ToolStepCall,
  type ToolStepResult,
} from '@/lib/ai'
import { runProviderCall } from '@/lib/ai/transport/provider-call'
import { CHAPTER_CLOSE_KIND } from '@/lib/chapters'
import { chapters, deltas, storyEntries, threads, type Delta } from '@/lib/db'
import { __resetDiagnosticsGate, clearBuffers, configureDiagnosticsGate } from '@/lib/diagnostics'
import {
  appSettingsStore,
  chaptersStore,
  currentStoryStore,
  entriesStore,
  generationStore,
  hydrateAppSettings,
  resetAllStores,
  type AppSettingsSnapshot,
  type RunState,
} from '@/lib/stores'

import {
  METADATA_REPLY,
  metadataReplyResult,
  openCloseFixture,
  putEntityRow,
  setSceneOf,
  twoPartWindow,
  type CloseFixture,
} from './__tests__/close-fixture'
import { realGenerateStructured, stallEachAttempt, timedOut } from './__tests__/stalled-provider'
import {
  CHAPTER_CLOSE_AGENT_RESOLVES,
  CHAPTER_CLOSE_RESOLVES,
  ensureChapterClosePipelineRegistered,
} from './chapter-close'
import { closeAgentPhase } from './chapter-close-agent'
import { closeBoundaryPhase } from './chapter-close-boundary'
import { closeMetadataPhase } from './chapter-close-metadata'
import { readCloseRangeEntries } from './chapter-close-metadata-call'
import { closeReportPhase } from './chapter-close-report'
import { closeReversalPhase } from './chapter-close-reversal'
import { stepWith } from './close-agent/__tests__/agent-loop'
import { awarenessTask, resetRetrievalStep } from './close-agent/close-awareness'
import { embedRangeStep } from './close-agent/close-happenings'
import { normalizeStackablesStep } from './close-agent/close-stackables'
import { happeningsTask } from './close-agent/happenings'
import { identityTask } from './close-agent/identity'
import { lifecycleTask } from './close-agent/lifecycle'
import { loreTask } from './close-agent/lore'
import {
  __setCloseAgentSlots,
  closeAgentSlots,
  NO_CLOSE_TASKS,
  PRODUCTION_CLOSE_SLOTS,
} from './close-agent/slots'
import { threadsTask } from './close-agent/threads'
import { upkeepTask } from './close-agent/upkeep'
import { closeLedgerOf } from './close-intermediates'
import { readClassifierStatus } from './memory-chain'
import { expectRan, realDeltaActionPort } from '../__tests__/harness'
import { captureOf } from '../__tests__/turn-capture'
import { __resetRegistry, getPipeline } from '../authoring/registry'
import { configureDeltaActionPort } from '../runtime/action-port'
import { __resetBus, pipelineEventBus } from '../runtime/event-bus'
import { runPipeline } from '../runtime/orchestrator'
import type { PipelineEvent, TxResult } from '../types'

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateStructured: vi.fn(),
  generateToolStep: vi.fn(),
}))

vi.mock('@/lib/ai/transport/provider-call', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runProviderCall: vi.fn(),
}))

let f: CloseFixture

beforeEach(async () => {
  vi.resetAllMocks()
  __resetRegistry()
  __resetBus()
  ensureChapterClosePipelineRegistered()
  __setCloseAgentSlots(NO_CLOSE_TASKS)
  vi.mocked(generateStructured).mockResolvedValue(metadataReplyResult())
  f = await openCloseFixture()
})

afterEach(() => {
  __setCloseAgentSlots(undefined)
  resetAllStores()
})

const positionOf = (id: string): number => f.entries.find((e) => e.id === id)!.position

// A close or a re-run, by whichever record is pending on the branch.
async function runPending(): Promise<TxResult> {
  return expectRan(
    await runPipeline(CHAPTER_CLOSE_KIND, {
      storyId: f.storyId,
      branchId: f.branchId,
      db: f.ctx.db,
      runInTransaction: f.ctx.runInTransaction,
    }),
  )
}

async function runClose(endEntryId: string): Promise<TxResult> {
  generationStore.setPendingClose(f.branchId, { endEntryId })
  return runPending()
}

function recordEvents(): PipelineEvent[] {
  const events: PipelineEvent[] = []
  pipelineEventBus.subscribeAll((event) => {
    events.push(event)
  })
  return events
}

// The row a close's action targets, so a test can read which rows each write event named.
function targetOf(action: PipelineAction): string {
  switch (action.kind) {
    case 'createChapter':
      return action.payload.entry.id
    case 'stampEntryChapter':
    case 'updateChapter':
      return action.payload.id
    default:
      return action.kind
  }
}

type Write = {
  type: 'delta_group_emitted' | 'delta_emitted'
  entryId: string | null | undefined
  actions: [string, string, string][]
}

// Each write event of the run, in order: its anchor and each action's kind, target and source.
function recordWrites(): Write[] {
  const writes: Write[] = []
  const named = (a: PipelineAction): [string, string, string] => [a.kind, targetOf(a), a.source]
  pipelineEventBus.subscribeAll((event) => {
    if (event.type === 'delta_group_emitted')
      writes.push({ type: event.type, entryId: event.entryId, actions: event.actions.map(named) })
    else if (event.type === 'delta_emitted')
      writes.push({ type: event.type, entryId: event.entryId, actions: [named(event.action)] })
  })
  return writes
}

function liveClose(): RunState | undefined {
  return [...generationStore.getTxState().runs.values()].find((r) => r.kind === CHAPTER_CLOSE_KIND)
}

async function lastLogPosition(): Promise<number> {
  const [row] = await f.ctx.db
    .select({ lp: sql<number>`COALESCE(MAX(${deltas.logPosition}), 0)` })
    .from(deltas)
    .where(eq(deltas.branchId, f.branchId))
  return row?.lp ?? 0
}

async function deltasAfter(logPosition: number): Promise<Delta[]> {
  return (await f.ctx.db
    .select()
    .from(deltas)
    .where(and(eq(deltas.branchId, f.branchId), gt(deltas.logPosition, logPosition)))
    .orderBy(asc(deltas.logPosition))) as Delta[]
}

// Independent of the phase's own sum: straight from the column, by position.
async function sqlTokenSum(fromPosition: number, throughPosition: number): Promise<number> {
  const [row] = await f.ctx.db
    .select({ total: sql<number>`COALESCE(SUM(${storyEntries.contentTokens}), 0)` })
    .from(storyEntries)
    .where(
      and(
        eq(storyEntries.branchId, f.branchId),
        ne(storyEntries.kind, 'system'),
        gte(storyEntries.position, fromPosition),
        lte(storyEntries.position, throughPosition),
      ),
    )
  return row?.total ?? 0
}

function chapterRows() {
  return f.ctx.db
    .select()
    .from(chapters)
    .where(eq(chapters.branchId, f.branchId))
    .orderBy(asc(chapters.sequenceNumber))
}

function entryRows() {
  return f.ctx.db
    .select({
      id: storyEntries.id,
      position: storyEntries.position,
      chapterId: storyEntries.chapterId,
      contentTokens: storyEntries.contentTokens,
    })
    .from(storyEntries)
    .where(eq(storyEntries.branchId, f.branchId))
    .orderBy(asc(storyEntries.position))
}

async function branchState() {
  return {
    entries: (await entryRows()).map(({ id, chapterId }) => ({ id, chapterId })),
    chapters: (await chapterRows()).map(({ id }) => id),
    deltas: (await deltasAfter(0)).map(({ id }) => id),
  }
}

async function rewire(edit: (settings: AppSettingsSnapshot) => AppSettingsSnapshot) {
  const next = edit(appSettingsStore.getAppSettings())
  expect(await hydrateAppSettings(async () => next)).toEqual({ status: 'ok' })
}

// Profile timeouts are seconds. The fixture keeps the two targets on separate profiles.
function withTimeouts(seconds: { 'lore-mgmt': number; classifier: number }) {
  return (s: AppSettingsSnapshot): AppSettingsSnapshot => {
    const byProfile = new Map<string, number>([
      [s.assignments['lore-mgmt'], seconds['lore-mgmt']],
      [s.assignments.classifier, seconds.classifier],
    ])
    return {
      ...s,
      profiles: s.profiles.map((p) => ({ ...p, timeout: byProfile.get(p.id) ?? p.timeout })),
    }
  }
}

describe('the chapter-close declaration', () => {
  it('pins C2: five phases in order, lore-mgmt on boundary, metadata and agent, tool calling at the agent, and every field', () => {
    const pipeline = getPipeline(CHAPTER_CLOSE_KIND)
    const lore = [{ target: 'lore-mgmt' }]
    const loreWithTools = [{ target: 'lore-mgmt', requires: 'toolCalling' }]

    expect(CHAPTER_CLOSE_RESOLVES).toEqual(lore)
    expect(CHAPTER_CLOSE_AGENT_RESOLVES).toEqual(loreWithTools)
    expect(pipeline.kind).toBe('chapter-close')
    expect(pipeline.phases).toEqual([
      { name: 'boundary', run: closeBoundaryPhase, resolves: lore },
      { name: 'metadata', run: closeMetadataPhase, resolves: lore },
      { name: 'reversal', run: closeReversalPhase },
      { name: 'agent', run: closeAgentPhase, resolves: loreWithTools },
      { name: 'report', run: closeReportPhase },
    ])
    expect(pipeline.phases[2]).not.toHaveProperty('resolves')
    expect(pipeline.phases[4]).not.toHaveProperty('resolves')
    expect(pipeline.affordance).toBe('pill-and-banner')
    expect(pipeline.gateBehavior).toBe('hard-gate')
    expect(pipeline.interruptible).toBe('close')
    expect(pipeline.concurrencyPolicy).toEqual({
      blockedBy: [
        'per-turn',
        'periodic-classifier',
        'chapter-close',
        'chapter-summary-regen',
        'translation-retry',
      ],
    })
    expect(pipeline.chainsTo).toBeUndefined()
    expect(pipeline.onPreflightFailure).toBeUndefined()
    expect(pipeline.onPhaseException).toBeUndefined()
    expect(pipeline.onInterrupt).toBeUndefined()
  })

  // generation-pipeline.md → Multi-run txState: a close started while a re-run holds its branch
  // runs as that chapter's re-run.
  it("reserves a close in the 'rerun' slot while a re-run holds its branch, else in its own", () => {
    const { runSlot } = getPipeline(CHAPTER_CLOSE_KIND)
    expect(runSlot?.(f.branchId)).toBeNull()

    generationStore.setPendingRerun(f.branchId, { chapterId: 'chap_held' })

    expect(runSlot?.(f.branchId)).toBe('rerun')
    expect(runSlot?.('br_other')).toBeNull()
  })

  it('registers once, however often it is ensured', () => {
    const first = getPipeline(CHAPTER_CLOSE_KIND)

    expect(() => ensureChapterClosePipelineRegistered()).not.toThrow()
    expect(getPipeline(CHAPTER_CLOSE_KIND)).toBe(first)
  })
})

describe('openCloseFixture', () => {
  it('opens a counted branch, a create per entry past the opening, watermark at the tail', async () => {
    expect(f.entries.map((e) => e.kind)).toEqual([
      'opening',
      ...Array.from({ length: 6 }, () => ['user_action', 'ai_reply']).flat(),
    ])
    expect(f.entries.map((e) => e.position)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(f.replyIds).toEqual(f.entries.filter((e) => e.kind === 'ai_reply').map((e) => e.id))
    for (const row of await entryRows())
      expect(row.contentTokens, `entry ${row.position}`).toBeGreaterThan(0)

    const creates = await f.ctx.db
      .select({ targetId: deltas.targetId, actionId: deltas.actionId, entryId: deltas.entryId })
      .from(deltas)
      .where(and(eq(deltas.targetTable, 'story_entries'), eq(deltas.op, 'create')))
    expect(creates.map((d) => d.targetId).sort()).toEqual(
      f.entries
        .slice(1)
        .map((e) => e.id)
        .sort(),
    )
    expect(new Set(creates.map((d) => d.actionId)).size).toBe(6)
    for (const create of creates) expect(create.entryId, create.targetId).toBe(create.targetId)
    expect(await readClassifierStatus(f.branchId, f.ctx)).toMatchObject({
      state: 'idle',
      processedThrough: 13,
    })
    expect(currentStoryStore.getCurrentStory()).toMatchObject({
      storyId: f.storyId,
      branchId: f.branchId,
    })
    expect(appSettingsStore.getAppSettings().assignments['lore-mgmt']).not.toBe(
      appSettingsStore.getAppSettings().assignments.classifier,
    )
  })
})

describe('a committed close', () => {
  it('runs boundary, metadata, reversal, agent and report, in that order', async () => {
    const events = recordEvents()

    await runClose(f.replyIds[2]!)

    expect(events.flatMap((e) => (e.type === 'phase_start' ? [e.name] : []))).toEqual([
      'boundary',
      'metadata',
      'reversal',
      'agent',
      'report',
    ])
  })

  // Criterion 3.
  it('logs one create, a stamp per entry through the end and one update, under one action', async () => {
    const end = f.replyIds[2]!
    const before = await lastLogPosition()

    const run = await runClose(end)

    expect(run.outcome).toBe('completed')
    const [row] = await chapterRows()
    const through = f.entries.filter((e) => e.position <= positionOf(end))
    expect(through).toHaveLength(7)
    const written = await deltasAfter(before)
    expect(written.map((d) => [d.targetTable, d.op, d.targetId])).toEqual([
      ['chapters', 'create', row!.id],
      ...through.map((e) => ['story_entries', 'update', e.id]),
      ['chapters', 'update', row!.id],
    ])
    for (const delta of written) {
      expect(delta.actionId, delta.id).toBe(run.actionId)
      expect(delta.source, delta.id).toBe('chapter_close')
      expect(delta.entryId, delta.id).toBe(end)
      expect(isContentEditDelta(delta), delta.id).toBe(false)
    }
    expect(written.slice(1, -1).map((d) => d.undoPayload)).toEqual(
      through.map(() => ({ chapterId: null })),
    )
  })

  // C1: one group, the create first, then a stamp per entry in position order; the report after it.
  it('writes the create and every stamp as one group on the end entry, the report alone after it', async () => {
    const end = f.replyIds[2]!
    const writes = recordWrites()

    const run = await runClose(end)

    expect(run.outcome).toBe('completed')
    const [row] = await chapterRows()
    const through = f.entries.filter((e) => e.position <= positionOf(end))
    expect(writes).toEqual([
      {
        type: 'delta_group_emitted',
        entryId: end,
        actions: [
          ['createChapter', row!.id, 'chapter_close'],
          ...through.map((e): [string, string, string] => [
            'stampEntryChapter',
            e.id,
            'chapter_close',
          ]),
        ],
      },
      {
        type: 'delta_emitted',
        entryId: end,
        actions: [['updateChapter', row!.id, 'chapter_close']],
      },
    ])
  })

  // Criterion 4.
  it('writes the row over the range and leaves every entry past the end unstamped', async () => {
    const end = f.replyIds[2]!
    const startedAt = Date.now()

    const run = await runClose(end)

    const [row] = await chapterRows()
    expect(row).toMatchObject({
      sequenceNumber: 1,
      startEntryId: f.entries[0]!.id,
      endEntryId: end,
      title: METADATA_REPLY.title,
      summary: METADATA_REPLY.summary,
      theme: METADATA_REPLY.theme,
      keywords: METADATA_REPLY.keywords,
      closeReport: {
        version: 1,
        actionId: run.actionId,
        calls: [],
        stopped: [],
        noToolCalls: true,
      },
    })
    expect(row!.closedAt).toBeGreaterThanOrEqual(startedAt)
    expect(row!.closedAt).toBeLessThanOrEqual(Date.now())
    expect(row!.createdAt).toBe(row!.closedAt)
    for (const entry of await entryRows())
      expect(entry.chapterId, `entry ${entry.position}`).toBe(
        entry.position <= positionOf(end) ? row!.id : null,
      )
  })

  // Criterion 4: the rows past the end count, so a sum that ran past it would show.
  it('sums token_count over the range and stops at the end entry', async () => {
    const end = f.replyIds[2]!

    await runClose(end)

    const [row] = await chapterRows()
    const pastEnd = (await entryRows()).filter((e) => e.position > positionOf(end))
    expect(pastEnd.length).toBeGreaterThan(0)
    for (const entry of pastEnd)
      expect(entry.contentTokens, `entry ${entry.position}`).toBeGreaterThan(0)
    expect(row!.tokenCount).toBeGreaterThan(0)
    expect(row!.tokenCount).toBe(await sqlTokenSum(1, positionOf(end)))
  })

  it("numbers a second close 2 and starts it right after the first one's end", async () => {
    const first = f.replyIds[2]!
    const second = f.replyIds[5]!

    await runClose(first)
    await runClose(second)

    const [, row] = await chapterRows()
    const start = f.entries.find((e) => e.position === positionOf(first) + 1)!
    expect(row).toMatchObject({ sequenceNumber: 2, startEntryId: start.id, endEntryId: second })
    expect(row!.tokenCount).toBe(await sqlTokenSum(start.position, positionOf(second)))
  })

  // C2: a phase after the stamps reads the range by its ids, as one before them does.
  it("reads each closed chapter's range back as the rows it stamped", async () => {
    await runClose(f.replyIds[2]!)
    await runClose(f.replyIds[5]!)

    const rows = await entryRows()
    const closed = await chapterRows()
    expect(closed).toHaveLength(2)
    for (const chapter of closed) {
      const stamped = rows.filter((e) => e.chapterId === chapter.id).map((e) => e.id)
      expect(stamped.length, chapter.id).toBeGreaterThan(0)
      const read = await readCloseRangeEntries(f.ctx.db, f.branchId, {
        chapterId: chapter.id,
        startEntryId: chapter.startEntryId,
        endEntryId: chapter.endEntryId,
      })
      expect(
        read.map((e) => e.id),
        chapter.id,
      ).toEqual(stamped)
    }
  })
})

// Criterion 5.
describe('a cancelled close', () => {
  // The group lands whole; a Cancel is heard at the next phase boundary and reverses all of it.
  it('reverses the create and every stamp when Cancel lands after the group commits', async () => {
    const before = await branchState()
    const groups: string[][] = []
    const singles: string[] = []
    // The bus hears the group after it is dispatched; the reversal that follows emits no event.
    pipelineEventBus.subscribe('delta_group_emitted', (event) => {
      groups.push(event.actions.map((a) => a.kind))
      liveClose()?.abortController.abort()
    })
    pipelineEventBus.subscribe('delta_emitted', (event) => {
      singles.push(event.action.kind)
    })

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('aborted')
    expect(groups).toEqual([
      ['createChapter', ...Array.from({ length: 7 }, () => 'stampEntryChapter')],
    ])
    expect(singles).toEqual([])
    expect(await branchState()).toEqual(before)
    expect(entriesStore.getEntries(f.branchId).size).toBe(f.entries.length)
    expect(
      [...entriesStore.getEntries(f.branchId).values()].every((e) => e.chapterId === null),
    ).toBe(true)
    expect(chaptersStore.getChapters(f.branchId).size).toBe(0)
    expect(generationStore.getTxState().deferred.get(f.branchId)).toEqual({ close: true })
  })

  it('writes nothing when cancelled during the metadata call', async () => {
    let callSawCancel = false
    vi.mocked(generateStructured).mockImplementation(async (_t, _p, _s, _c, signal) => {
      liveClose()!.abortController.abort()
      callSawCancel = signal.aborted
      return { status: 'aborted', recoverable: [] }
    })
    const before = await branchState()
    const emitted: unknown[] = []
    pipelineEventBus.subscribe('delta_emitted', (event) => {
      emitted.push(event)
    })
    pipelineEventBus.subscribe('delta_group_emitted', (event) => {
      emitted.push(event)
    })

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('aborted')
    expect(emitted).toEqual([])
    expect(callSawCancel).toBe(true)
    expect(await branchState()).toEqual(before)
    expect(generationStore.getTxState().deferred.get(f.branchId)).toEqual({ close: true })
  })
})

// A chapter row must sit over a fully stamped range: a refused group, or an action in it that
// noops, fails the close, and its abort reverses whatever landed.
describe('a close whose group does not land whole', () => {
  afterEach(() => {
    configureDeltaActionPort(realDeltaActionPort())
  })

  it('fails as action-layer when the group is refused whole, writing nothing', async () => {
    configureDeltaActionPort({
      ...realDeltaActionPort(),
      applyDeltaActionGroupWithOutcomes: async (): Promise<GroupOutcome> => ({
        status: 'rejected',
        reason: 'forced refusal',
      }),
    })
    const before = await branchState()

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('failed')
    expect(run.error).toEqual({
      kind: 'action-layer',
      detail: 'chapter-close: createChapter and 7 stampEntryChapter not applied: forced refusal',
    })
    expect(await branchState()).toEqual(before)
  })

  it('fails as action-layer naming the action a noop left unwritten, and reverses what landed', async () => {
    let landed = 0
    configureDeltaActionPort({
      ...realDeltaActionPort(),
      applyDeltaActionGroupWithOutcomes: async (actions, args, ctx) => {
        const real = await applyDeltaActionGroupWithOutcomes(actions, args, ctx)
        if (real.status !== 'ok') return real
        landed = real.outcomes.filter((o) => o.status === 'landed').length
        const last = real.outcomes.length - 1
        return {
          status: 'ok',
          outcomes: real.outcomes.map(
            (o, i): ActionOutcome => (i === last ? { status: 'noop', reason: 'forced noop' } : o),
          ),
        }
      },
    })
    const before = await branchState()

    const run = await runClose(f.replyIds[2]!)

    // The create and seven stamps really landed before the phase failed.
    expect(landed).toBe(8)
    expect(run.outcome).toBe('failed')
    expect(run.error).toEqual({
      kind: 'action-layer',
      detail: 'chapter-close: stampEntryChapter not applied: forced noop',
    })
    expect(await branchState()).toEqual(before)
    expect(
      [...entriesStore.getEntries(f.branchId).values()].every((e) => e.chapterId === null),
    ).toBe(true)
    expect(chaptersStore.getChapters(f.branchId).size).toBe(0)
  })
})

// observability.md → Run summary and outcome reporting: `ch. N` survives a later failure.
describe("a close's run summary", () => {
  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
  })

  afterEach(() => {
    clearBuffers()
    __resetDiagnosticsGate()
    configureDeltaActionPort(realDeltaActionPort())
  })

  it('holds the chapter and its number once the close commits', async () => {
    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('completed')
    const [row] = await chapterRows()
    expect(captureOf(run.actionId)?.summary).toEqual({
      kind: 'chapter-close',
      chapterId: row!.id,
      sequenceNumber: 1,
    })
  })

  it('keeps both when a phase after metadata fails', async () => {
    // The report phase's single write is the close's only applyDeltaAction call.
    configureDeltaActionPort({
      ...realDeltaActionPort(),
      applyDeltaAction: async (args, ctx) => {
        if (args.action.kind === 'updateChapter') throw new Error('report write failed')
        return realDeltaActionPort().applyDeltaAction(args, ctx)
      },
    })
    const writes = recordWrites()

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('failed')
    expect(run.error).toMatchObject({ kind: 'action-layer', detail: 'report write failed' })
    const [group] = writes
    expect(group?.actions[0]).toEqual(['createChapter', expect.any(String), 'chapter_close'])
    // Reversed with the run: the summary is all that still names the chapter.
    expect(await chapterRows()).toEqual([])
    expect(captureOf(run.actionId)?.summary).toEqual({
      kind: 'chapter-close',
      chapterId: group!.actions[0]![1],
      sequenceNumber: 1,
    })
  })
})

// Criterion 6.
describe('a failed close', () => {
  const OVER = {
    detectedBy: 'check',
    estimate: 71_234,
    window: 65_536,
    windowSource: 'configured',
    providerId: 'prov_close',
    modelId: 'lore-model',
  } as const
  const CUT = {
    cause: 'max-output',
    outputTokens: 512,
    reasoningTokens: null,
    maxOutput: 512,
    window: null,
    providerId: 'prov_close',
    modelId: 'lore-model',
    fromOverride: false,
  } as const

  it.each([
    [
      'a provider failure',
      { tier: 'provider', reason: 'network', detail: 'connect ECONNREFUSED' },
      { kind: 'provider', reason: 'network', detail: 'connect ECONNREFUSED' },
    ],
    [
      'a reply that never parsed',
      { tier: 'parse', detail: 'the reply held no JSON object', attempt: 2 },
      { kind: 'phase-logic', detail: 'the reply held no JSON object' },
    ],
    [
      'a window refusal',
      { tier: 'context-window', ...OVER },
      { kind: 'context-window', target: 'lore-mgmt', ...OVER },
    ],
    [
      'a reply cut off',
      { tier: 'reply-cut-off', ...CUT },
      { kind: 'reply-cut-off', target: 'lore-mgmt', ...CUT },
    ],
  ] as const)('fails on %s and writes no row', async (_label, callError, runError) => {
    vi.mocked(generateStructured).mockResolvedValue({
      status: 'failed',
      error: callError,
      recoverable: [],
    })
    const before = await branchState()

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('failed')
    expect(run.error).toEqual(runError)
    expect(await chapterRows()).toEqual([])
    expect(await branchState()).toEqual(before)
  })

  // Real timers: two 50 ms attempts and the 500 ms backoff between them.
  it("fails after two attempts at the lore-mgmt profile's timeout, not the classifier's", async () => {
    await rewire(withTimeouts({ 'lore-mgmt': 0.05, classifier: 2 }))
    vi.mocked(generateStructured).mockImplementation(realGenerateStructured)
    stallEachAttempt()

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('failed')
    expect(run.error).toEqual(timedOut('lore-mgmt: timeout after 50ms'))
    expect(runProviderCall).toHaveBeenCalledTimes(2)
    expect(await chapterRows()).toEqual([])
  })

  it('fails at pre-flight, with no provider call, when lore-mgmt is unassigned', async () => {
    await rewire(({ assignments: { 'lore-mgmt': _unassigned, ...assignments }, ...s }) => ({
      ...s,
      assignments,
    }))
    const events = recordEvents()

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('failed')
    expect(run.error).toEqual({
      kind: 'config-resolver',
      failure: 'no-profile-assigned',
      target: 'lore-mgmt',
      phaseName: 'boundary',
    })
    expect(generateStructured).not.toHaveBeenCalled()
    expect(events.some((e) => e.type === 'phase_start')).toBe(false)
    expect(await chapterRows()).toEqual([])
  })
})

// A reply with no tool call, which ends a task (memory/chapter-close.md → Conversations).
const NO_CALL_STEP: ToolStepResult = {
  status: 'ok',
  step: {
    calls: [],
    invalidCalls: [],
    responseMessages: [
      { role: 'assistant', content: [{ type: 'text', text: 'Nothing to change.' }] },
    ],
    text: 'Nothing to change.',
    finishReason: 'stop',
    usage: {
      inputTokens: 100,
      inputTokenDetails: { noCacheTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
      outputTokens: 5,
      outputTokenDetails: { textTokens: 5, reasoningTokens: 0 },
      totalTokens: 105,
    },
  },
  recoverable: [],
}

describe('the agent phase with the production slots', () => {
  beforeEach(() => {
    __setCloseAgentSlots(undefined)
    vi.mocked(generateToolStep).mockResolvedValue(NO_CALL_STEP)
  })

  it('runs normalization, the range embed and Happenings before the parts, the five prose tasks in each part, then Awareness and the reset', () => {
    expect(closeAgentSlots()).toBe(PRODUCTION_CLOSE_SLOTS)
    const [stackables, embed, consolidation, ...beforeRest] = PRODUCTION_CLOSE_SLOTS.before
    expect(stackables?.kind === 'code' && stackables.step).toBe(normalizeStackablesStep)
    expect(embed?.kind === 'code' && embed.step).toBe(embedRangeStep)
    expect(consolidation?.kind === 'task' && consolidation.def).toBe(happeningsTask)
    expect(beforeRest).toEqual([])
    const [lore, identity, threads, upkeep, lifecycle, ...rest] = PRODUCTION_CLOSE_SLOTS.perPart
    expect(lore?.kind === 'task' && lore.def).toBe(loreTask)
    expect(identity?.kind === 'task' && identity.def).toBe(identityTask)
    expect(threads?.kind === 'task' && threads.def).toBe(threadsTask)
    expect(upkeep?.kind === 'task' && upkeep.def).toBe(upkeepTask)
    expect(lifecycle?.kind === 'task' && lifecycle.def).toBe(lifecycleTask)
    expect(rest).toEqual([])
    const [awareness, reset, ...afterRest] = PRODUCTION_CLOSE_SLOTS.after
    expect(awareness?.kind === 'task' && awareness.def).toBe(awarenessTask)
    expect(reset?.kind === 'code' && reset.step).toBe(resetRetrievalStep)
    expect(afterRest).toEqual([])
  })

  it('freezes both slot tables and each slot', () => {
    for (const table of [PRODUCTION_CLOSE_SLOTS, NO_CLOSE_TASKS]) {
      expect(Object.isFrozen(table)).toBe(true)
      for (const slot of Object.values(table)) expect(Object.isFrozen(slot)).toBe(true)
    }
    expect(NO_CLOSE_TASKS).toEqual({ before: [], perPart: [], after: [] })
  })

  // The fixture holds no row: Lore reads the turns and calls no tool; the other six tasks make no
  // call, and the code steps find nothing to write. The range embed resolves no embedder here (the
  // fixture has none), so this test guards the empty-chapter no-embedder claim.
  it('ends a close that touches no row with the row, its stamps and a report of no tool calls', async () => {
    const end = f.replyIds[2]!
    const events = recordEvents()
    let ledgerAtAgentEnd: unknown
    pipelineEventBus.subscribeAll((event) => {
      if (event.type === 'phase_complete' && event.name === 'agent')
        ledgerAtAgentEnd = closeLedgerOf(liveClose()!.intermediates)
    })

    const run = await runClose(end)

    expect(run.outcome).toBe('completed')
    expect(events.filter((event) => event.type === 'close_task_start')).toEqual([
      { type: 'close_task_start', task: 'happenings', part: 0, index: 1, total: 7 },
      { type: 'close_task_start', task: 'lore', part: 1, index: 2, total: 7 },
      { type: 'close_task_start', task: 'identity', part: 1, index: 3, total: 7 },
      { type: 'close_task_start', task: 'threads', part: 1, index: 4, total: 7 },
      { type: 'close_task_start', task: 'upkeep', part: 1, index: 5, total: 7 },
      { type: 'close_task_start', task: 'lifecycle', part: 1, index: 6, total: 7 },
      { type: 'close_task_start', task: 'awareness', part: 0, index: 7, total: 7 },
    ])
    expect(generateToolStep).toHaveBeenCalledTimes(1)
    expect(Object.keys(vi.mocked(generateToolStep).mock.calls[0]![1].tools)).toEqual([
      'read_row',
      'create_lore',
      'update_lore',
    ])
    expect(ledgerAtAgentEnd).toEqual({ calls: [], stopped: [], noToolCalls: true })
    const [row] = await chapterRows()
    expect(row!.closeReport).toEqual({
      version: 1,
      actionId: run.actionId,
      calls: [],
      stopped: [],
      noToolCalls: true,
    })
    for (const entry of await entryRows())
      expect(entry.chapterId, `entry ${entry.position}`).toBe(
        entry.position <= positionOf(end) ? row!.id : null,
      )
  })
})

// memory/chapter-close.md → 3a: each close snapshots its cap as it starts.
describe('the lore cap, changed while a close runs', () => {
  const createCall = (toolCallId: string, title: string, turn: string): ToolStepCall => ({
    toolCallId,
    toolName: 'create_lore',
    input: {
      title,
      body: 'Kept by the ferrymen since the river was charted.',
      turns: [turn],
      why: 'The ferryman names it.',
    },
  })

  it('stays what it was at the start, in every part', async () => {
    // Two parts over the opening and three turns: t1 to t5, then t6 and t7.
    f = await openCloseFixture({ loreWindow: twoPartWindow(7) })
    await rewire((s) => ({ ...s, closeLoreCreateCap: 2 }))
    __setCloseAgentSlots({ before: [], perPart: [{ kind: 'task', def: loreTask }], after: [] })
    vi.mocked(generateStructured).mockImplementation(async () => {
      await rewire((s) => ({ ...s, closeLoreCreateCap: 9 }))
      return metadataReplyResult()
    })
    vi.mocked(generateToolStep)
      .mockResolvedValue(stepWith([]))
      .mockResolvedValueOnce(stepWith([createCall('k1', 'The ferry toll', 't5')]))
      .mockResolvedValueOnce(stepWith([]))
      .mockResolvedValueOnce(
        stepWith([
          createCall('k2', 'The night crossing', 't7'),
          createCall('k3', 'The river charter', 't7'),
        ]),
      )

    const run = await runClose(f.replyIds[2]!)

    expect(run.outcome).toBe('completed')
    expect(appSettingsStore.getAppSettings().closeLoreCreateCap).toBe(9)
    const asked = vi.mocked(generateToolStep).mock.calls.map(([, request]) => request.prompt.user)
    expect(asked).toHaveLength(4)
    expect(asked[0]).toContain('At most 2 new lore rows per chapter, across all its parts; 2 left.')
    expect(asked[2]).toContain('At most 2 new lore rows per chapter, across all its parts; 1 left.')
    const [row] = await chapterRows()
    expect(row?.closeReport?.calls.map((call) => [call.part, call.result, call.reason])).toEqual([
      [1, 'ok', undefined],
      [2, 'ok', undefined],
      [2, 'rejected', 'lore-cap'],
    ])
    const created = (await deltasAfter(0)).filter(
      (delta) => delta.targetTable === 'lore' && delta.op === 'create',
    )
    expect(created).toHaveLength(2)
  })
})

// memory/chapter-close.md → Conversations: one shape per close. A re-run takes it from the config
// its own cut parks.
describe('a re-run under single', () => {
  const opensTask = (task: string) => ({
    role: 'user',
    content: expect.stringMatching(new RegExp(`^# Your task: ${task}\\n`)),
  })

  const loreConversation = () => {
    const { profiles, assignments } = appSettingsStore.getAppSettings()
    return profiles.find((p) => p.id === assignments['lore-mgmt'])?.closeConversation
  }

  const setLoreConversation = (closeConversation: 'split' | 'single') =>
    rewire((s) => ({
      ...s,
      profiles: s.profiles.map((p) =>
        p.id === s.assignments['lore-mgmt'] ? { ...p, closeConversation } : p,
      ),
    }))

  it('sends its prose tasks one conversation', async () => {
    // A character and a bare item in scene and an open thread: every prose task has a start.
    const wren = 'char_00000000-0000-4000-8000-00000000d001'
    const satchel = 'item_00000000-0000-4000-8000-00000000d002'
    await putEntityRow(f, { id: wren, kind: 'character', name: 'Wren' })
    await putEntityRow(f, { id: satchel, kind: 'item', name: 'Satchel' })
    await setSceneOf(f, f.replyIds[0]!, [wren, satchel])
    await f.ctx.db.insert(threads).values({
      id: 'thr_00000000-0000-4000-8000-00000000d003',
      branchId: f.branchId,
      title: 'Deliver the letter',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await runClose(f.replyIds[2]!)
    const [closed] = await chapterRows()
    // Set after the close, so only the re-run can have read it.
    await setLoreConversation('single')
    // Put back once the cut has parked its config, so a later read of the store gets `split`.
    let flipped: Promise<void> | undefined
    pipelineEventBus.subscribeAll((event) => {
      if (event.type === 'phase_complete' && event.name === 'metadata')
        flipped = setLoreConversation('split')
    })
    __setCloseAgentSlots(undefined)
    const storedAtStep: (string | undefined)[] = []
    vi.mocked(generateToolStep).mockImplementation(async () => {
      storedAtStep.push(loreConversation())
      return NO_CALL_STEP
    })

    generationStore.setPendingRerun(f.branchId, { chapterId: closed!.id })
    const run = await runPending()
    await flipped

    expect([run.outcome, run.error]).toEqual(['completed', undefined])
    expect(storedAtStep[0]).toBe('split')
    // The close's metadata call alone: a re-run keeps the row and asks for none.
    expect(generateStructured).toHaveBeenCalledTimes(1)
    const [opening, ...later] = vi.mocked(generateToolStep).mock.calls.map(([, request]) => request)
    expect(opening!.messages).toEqual([])
    expect(opening!.prompt.user).toMatch(/^# Your task: lore\n/)
    expect(Object.keys(opening!.tools)).toHaveLength(14)
    expect(later.map((request) => request.messages.at(-1))).toEqual(
      ['identity', 'threads', 'upkeep', 'lifecycle'].map(opensTask),
    )
    expect(later[0]!.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Nothing to change.' }] },
      opensTask('identity'),
    ])
    let held = opening!.messages
    for (const request of later) {
      expect(request.prompt).toEqual(opening!.prompt)
      expect(Object.keys(request.tools)).toEqual(Object.keys(opening!.tools))
      expect(request.messages.slice(0, held.length)).toEqual(held)
      held = request.messages
    }
  })
})
