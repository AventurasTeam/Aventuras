import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { deltas, probeCaptures, storyEntries } from '@/lib/db'
import { configureDiagnosticsGate } from '@/lib/diagnostics'
import { currentStoryStore, entriesStore, hydrateAppSettings } from '@/lib/stores'

import { openStory, sseFetch, WORKING_CONFIG } from './__tests__/fixtures'
import { regenerateTurn } from './regenerate-turn'
import { submitTurn } from './submit-turn'
import { expectRan, makeHarness, resetSingletons } from '../../pipeline/__tests__/harness'

// The pass is mocked: what's under test is the phase's capture, written from whatever it returns.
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

type Db = Awaited<ReturnType<typeof makeHarness>>['db']

const IDS = { storyId: 's1', branchId: 'b1' }
const ACTION = { content: 'I light the lantern.', composerMode: 'do' }

async function openProbedStory(db: Db): Promise<void> {
  await openStory(db, 's1', 'b1')
  const open = currentStoryStore.getCurrentStory()
  if (open == null) throw new Error('story not open')
  currentStoryStore.set({ ...open, settings: { ...open.settings, probe_mode_active: true } })
  entriesStore.hydrate('b1', [])
  await hydrateAppSettings(async () => WORKING_CONFIG)
}

const captureRows = (db: Db) =>
  db.select({ id: probeCaptures.id, actionId: probeCaptures.actionId }).from(probeCaptures)

async function entryOfKind(db: Db, kind: 'user_action' | 'ai_reply'): Promise<string> {
  const rows = await db
    .select({ id: storyEntries.id })
    .from(storyEntries)
    .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.kind, kind)))
  expect(rows).toHaveLength(1)
  return rows[0].id
}

async function createActionIdOf(db: Db, entryId: string): Promise<string> {
  const rows = await db
    .select({ actionId: deltas.actionId })
    .from(deltas)
    .where(
      and(
        eq(deltas.branchId, 'b1'),
        eq(deltas.targetTable, 'story_entries'),
        eq(deltas.targetId, entryId),
        eq(deltas.op, 'create'),
      ),
    )
  expect(rows).toHaveLength(1)
  return rows[0].actionId
}

describe("a probe capture's action id", () => {
  beforeEach(() => {
    resetSingletons()
    // WORKING_CONFIG stores diagnostics off, so only the effective gate lets a capture write.
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
    vi.stubGlobal('fetch', sseFetch(['The lantern catches.']))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSingletons()
  })

  it("is the action id of its reply's create delta", async () => {
    const { ctx, db } = await makeHarness()
    await openProbedStory(db)

    const result = expectRan(await submitTurn(IDS, ACTION, ctx))

    expect(result.outcome).toBe('completed')
    const captures = await captureRows(db)
    expect(captures).toHaveLength(1)
    expect(captures[0].actionId).toBe(await createActionIdOf(db, await entryOfKind(db, 'ai_reply')))
  })

  it("after a regenerate is the new reply's, and the first capture's matches no reply", async () => {
    const { ctx, db } = await makeHarness()
    await openProbedStory(db)
    expect(expectRan(await submitTurn(IDS, ACTION, ctx)).outcome).toBe('completed')
    const firstCaptures = await captureRows(db)
    expect(firstCaptures).toHaveLength(1)
    const [first] = firstCaptures
    const firstReplyId = await entryOfKind(db, 'ai_reply')

    const regen = await regenerateTurn(IDS, firstReplyId, ctx, { expectedCounts: undefined })

    expect(regen.status).toBe('ran')
    if (regen.status !== 'ran') return
    expect(expectRan(regen.result).outcome).toBe('completed')
    const replyId = await entryOfKind(db, 'ai_reply')
    expect(replyId).not.toBe(firstReplyId)
    const captures = await captureRows(db)
    expect(captures).toContainEqual(first)
    const later = captures.filter((c) => c.id !== first.id)
    expect(later).toHaveLength(1)
    expect(later[0].actionId).toBe(await createActionIdOf(db, replyId))
    // A first submission's action also created the user action, which outlives the regenerate.
    const firstActionCreates = await db
      .select({ targetId: deltas.targetId })
      .from(deltas)
      .where(
        and(
          eq(deltas.actionId, first.actionId),
          eq(deltas.targetTable, 'story_entries'),
          eq(deltas.op, 'create'),
        ),
      )
    expect(firstActionCreates).toEqual([{ targetId: await entryOfKind(db, 'user_action') }])
  })
})
